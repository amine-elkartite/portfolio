import {randomUUID,randomBytes} from 'node:crypto';
import slugify from 'slugify';
import {pool} from '../config/database.js';
import {GitHubClient,GitHubError,PAGE_SIZE,FATAL_CODES} from './github-client.js';
import {analyze,earlyDecision,mergeGenerated,generatedFields,json,ANALYZER_VERSION} from './github-analysis.js';
import {verifyDemo} from './github-demo.js';

const encode=value=>value!==null&&typeof value==='object'?JSON.stringify(value):value;
const metadata=r=>({id:r.id,name:r.name,full_name:r.full_name,owner:{login:r.owner.login,type:r.owner.type},private:r.private,visibility:r.private||r.visibility&&r.visibility!=='public'?'private':'public',fork:r.fork,archived:r.archived,disabled:r.disabled,size:r.size,default_branch:r.default_branch,homepage:r.homepage||null,description:r.description||null,topics:r.topics||[],pushed_at:r.pushed_at});
// Fields whose change means the repository must be analyzed again during an incremental run.
const tracked=['name','full_name','visibility','fork','archived','disabled','default_branch','homepage','description','topics','pushed_at'];
const unchangedSince=(previous,next)=>tracked.every(k=>JSON.stringify(previous?.[k]??null)===JSON.stringify(next[k]??null));
// Private slugs carry no information; public slugs are readable for search engines.
export const privateSlug=()=>`projet-confidentiel-${randomBytes(5).toString('hex')}`;
async function publicSlug(conn,title) {
  const root=slugify(String(title||'projet'),{lower:true,strict:true,locale:'fr'}).slice(0,80)||'projet';
  const [rows]=await conn.execute('SELECT slug FROM projects WHERE slug=? OR slug LIKE ?',[root,`${root}-%`]);
  const taken=new Set(rows.map(r=>r.slug));
  if(!taken.has(root))return root;
  for(let n=2;n<1000;n++)if(!taken.has(`${root}-${n}`))return `${root}-${n}`;
  return `${root}-${randomBytes(3).toString('hex')}`;
}
export const MODES=['incremental','full'];
export class GitHubSync {
  constructor({db=pool,clientFactory=()=>new GitHubClient({signal:AbortSignal.timeout(18000)}),demoVerifier=verifyDemo}={}) {this.db=db;this.clientFactory=clientFactory;this.demoVerifier=demoVerifier;}
  async status() {
    const [[state],[repos],[history]]=await Promise.all([
      this.db.query('SELECT run_id,mode,phase,page,login,started_at,finished_at,last_error,retry_at FROM github_sync_state WHERE id=1'),
      this.db.query('SELECT r.repo_id,r.full_name,r.owner,r.visibility,r.seen_run,r.sync_status,r.decision,r.decision_override,r.reason,r.change_kind,r.excluded,r.available,r.attempts,r.last_error_at,r.last_synced_at,r.manual_fields,p.id project_id,p.title,p.slug,p.status,p.featured,p.private_reviewed,p.category FROM github_repositories r LEFT JOIN projects p ON p.github_repo_id=r.repo_id ORDER BY r.full_name'),
      this.db.query('SELECT run_id,mode,status,started_at,finished_at,discovered,analyzed,skipped,failed,error FROM github_sync_runs ORDER BY started_at DESC LIMIT 8')
    ]);
    const s=state[0]||{phase:'idle'},inRun=repos.filter(r=>s.run_id&&r.seen_run===s.run_id);
    const excluded=r=>r.excluded||r.decision==='exclude';
    return {state:s,configured:Boolean(process.env.GITHUB_TOKEN),repositories:repos,history,
      progress:{total:inRun.length,processed:inRun.filter(r=>r.sync_status!=='queued').length},
      counts:{total:repos.length,public:repos.filter(r=>r.visibility==='public').length,private:repos.filter(r=>r.visibility!=='public').length,
        imported:repos.filter(r=>r.project_id).length,published:repos.filter(r=>r.status==='published').length,
        drafts:repos.filter(r=>r.project_id&&r.status!=='published').length,
        review:repos.filter(r=>r.project_id&&r.status==='draft'&&!excluded(r)&&r.available).length,
        excluded:repos.filter(excluded).length,failed:repos.filter(r=>r.sync_status==='failed').length,
        unavailable:repos.filter(r=>!r.available).length}};
  }
  async lease(work) {
    const token=randomUUID();
    const [locked]=await this.db.execute('UPDATE github_sync_state SET lease_token=?,lease_until=DATE_ADD(NOW(3),INTERVAL 90 SECOND) WHERE id=1 AND (lease_until IS NULL OR lease_until<NOW(3))',[token]);
    if(!locked.affectedRows)throw new GitHubError('GITHUB_SYNC_BUSY',409);
    try{return await work();}finally{await this.db.execute('UPDATE github_sync_state SET lease_token=NULL,lease_until=NULL WHERE id=1 AND lease_token=?',[token]);}
  }
  async assertNotPaused(state) {
    if(state.retry_at&&new Date(state.retry_at)>new Date())throw new GitHubError('GITHUB_RATE_LIMITED',503,{retryAt:new Date(state.retry_at)});
  }
  async start({mode='incremental'}={}) {
    if(!MODES.includes(mode))throw new GitHubError('GITHUB_INVALID_MODE',422);
    return this.lease(async()=>{
      const [[state]]=await this.db.query('SELECT * FROM github_sync_state WHERE id=1');
      await this.assertNotPaused(state);
      if(['discovering','analyzing'].includes(state.phase))return {phase:state.phase,mode:state.mode,resumed:true};
      const me=await this.clientFactory().me();
      if(process.env.GITHUB_ACCOUNT&&me.login!==process.env.GITHUB_ACCOUNT)throw new GitHubError('GITHUB_ACCOUNT_MISMATCH',409);
      const run=randomUUID();
      await this.db.execute("UPDATE github_sync_state SET run_id=?,mode=?,phase='discovering',page=1,login=?,started_at=NOW(3),finished_at=NULL,last_error=NULL,retry_at=NULL WHERE id=1",[run,mode,me.login]);
      await this.db.execute("INSERT INTO github_sync_runs (run_id,mode,status,started_at) VALUES (?,?,'running',NOW(3))",[run,mode]);
      return {phase:'discovering',mode,run_id:run};
    });
  }
  async step() {
    return this.lease(async()=>{
      const [[state]]=await this.db.query('SELECT * FROM github_sync_state WHERE id=1');
      if(!['discovering','analyzing'].includes(state.phase))return {phase:state.phase};
      await this.assertNotPaused(state);
      try{
        if(state.phase==='discovering')return await this.discover(state);
        const [[row]]=await this.db.execute("SELECT * FROM github_repositories WHERE seen_run=? AND sync_status='queued' ORDER BY repo_id LIMIT 1",[state.run_id]);
        if(!row){
          await this.db.query("UPDATE github_sync_state SET phase='completed',finished_at=NOW(3),last_error=NULL,retry_at=NULL WHERE id=1");
          await this.db.execute("UPDATE github_sync_runs SET status='completed',finished_at=NOW(3),error=NULL WHERE run_id=?",[state.run_id]);
          return {phase:'completed'};
        }
        try{
          const repo=json(row.metadata),early=earlyDecision(repo),override=row.decision_override==='include';
          if(row.excluded||early&&!override){
            if(row.excluded||!(json(row.manual_fields)||[]).includes('status'))await this.db.execute("UPDATE projects SET status='draft' WHERE github_repo_id=?",[row.repo_id]);
            await this.db.execute("UPDATE github_repositories SET sync_status='done',decision='exclude',reason=?,attempts=0,last_synced_at=NOW(3) WHERE repo_id=?",[row.excluded?'Exclu par l’administrateur.':early,row.repo_id]);
            await this.db.execute('UPDATE github_sync_runs SET analyzed=analyzed+1 WHERE run_id=?',[state.run_id]);
            return {phase:'analyzing'};
          }
          const evidence=await this.clientFactory().inspect(repo,state.login);
          const result=analyze(repo,evidence,state.login,{override});
          if(evidence.treeSha){const [duplicates]=await this.db.execute("SELECT repo_id FROM github_repositories WHERE repo_id<>? AND JSON_UNQUOTE(JSON_EXTRACT(evidence,'$.treeSha'))=? LIMIT 1",[repo.id,evidence.treeSha]);if(duplicates.length&&result.decision!=='exclude'){result.decision='review';result.reason='Un autre dépôt possède une arborescence identique : vérifier le doublon.';}}
          if(repo.visibility==='public')result.generated.live_url=await this.demoVerifier(repo.homepage);
          await this.persist(repo,result);
          await this.db.execute('UPDATE github_sync_runs SET analyzed=analyzed+1 WHERE run_id=?',[state.run_id]);
        }catch(error){
          if(FATAL_CODES.has(error.code))throw error;
          await this.db.execute("UPDATE github_repositories SET sync_status='failed',reason=?,attempts=attempts+1,last_error_at=NOW(3) WHERE repo_id=?",[safeError(error),row.repo_id]);
          await this.db.execute('UPDATE github_sync_runs SET failed=failed+1 WHERE run_id=?',[state.run_id]);
        }
        return {phase:'analyzing'};
      }catch(error){
        const code=safeError(error),retryAt=error.retryAt instanceof Date?error.retryAt:null;
        await this.db.execute('UPDATE github_sync_state SET last_error=?,retry_at=? WHERE id=1',[code,retryAt]);
        await this.db.execute('UPDATE github_sync_runs SET error=? WHERE run_id=?',[code,state.run_id]);
        throw new GitHubError(code,error.status===409?409:503,retryAt?{retryAt}:{});
      }
    });
  }
  async discover(state) {
    const repos=await this.clientFactory().repositories(state.page);
    const conn=await this.db.getConnection();
    let skipped=0;
    try{
      await conn.beginTransaction();
      const [existing]=repos.length?await conn.query('SELECT repo_id,metadata,evidence,sync_status FROM github_repositories WHERE repo_id IN (?) FOR UPDATE',[repos.map(r=>r.id)]):[[]];
      const previous=new Map(existing.map(r=>[Number(r.repo_id),r]));
      for(const repo of repos){
        const data=metadata(repo),old=previous.get(Number(repo.id));
        const skip=state.mode==='incremental'&&old&&old.sync_status==='done'&&json(old.evidence)?.analyzer===ANALYZER_VERSION&&unchangedSince(json(old.metadata),data);
        if(skip)skipped++;
        await conn.execute(`INSERT INTO github_repositories (repo_id,full_name,owner,visibility,metadata,seen_run) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE full_name=VALUES(full_name),owner=VALUES(owner),visibility=VALUES(visibility),metadata=VALUES(metadata),seen_run=VALUES(seen_run),available=TRUE,sync_status=?,change_kind=IF(?,'unchanged',change_kind),last_synced_at=IF(?,NOW(3),last_synced_at)`,[repo.id,repo.full_name,repo.owner.login,data.visibility,JSON.stringify(data),state.run_id,skip?'done':'queued',skip?1:0,skip?1:0]);
        // A formerly public project must stop being public before any further analysis.
        if(data.visibility!=='public')await conn.execute("UPDATE projects SET source_visibility='private',private_reviewed=FALSE,status='draft',github_url=NULL,live_url=NULL,slug=? WHERE github_repo_id=? AND source_visibility<>'private'",[privateSlug(),repo.id]);
      }
      const last=repos.length<PAGE_SIZE;
      if(last){
        await conn.execute("UPDATE github_repositories SET available=FALSE,sync_status='unavailable',reason='Dépôt devenu inaccessible pour le compte GitHub configuré.' WHERE seen_run IS NULL OR seen_run<>?",[state.run_id]);
        await conn.execute("UPDATE projects p JOIN github_repositories r ON r.repo_id=p.github_repo_id SET p.status='draft',p.private_reviewed=FALSE WHERE r.available=FALSE");
        await conn.query("UPDATE github_sync_state SET phase='analyzing',last_error=NULL,retry_at=NULL WHERE id=1");
      }else await conn.query('UPDATE github_sync_state SET page=page+1,last_error=NULL,retry_at=NULL WHERE id=1');
      await conn.execute('UPDATE github_sync_runs SET discovered=discovered+?,skipped=skipped+? WHERE run_id=?',[repos.length,skipped,state.run_id]);
      await conn.commit();return {phase:last?'analyzing':'discovering',discovered:repos.length,skipped};
    }catch(error){await conn.rollback();throw error;}finally{conn.release();}
  }
  async persist(repo,result) {
    const conn=await this.db.getConnection();
    try{
      await conn.beginTransaction();
      const [[tracking]]=await conn.execute('SELECT * FROM github_repositories WHERE repo_id=? FOR UPDATE',[repo.id]);
      if(tracking.excluded){await conn.commit();return;}
      let [[project]]=await conn.execute('SELECT * FROM projects WHERE github_repo_id=? FOR UPDATE',[repo.id]);
      let locks=json(tracking.manual_fields)||[];
      let changeKind='unchanged';
      if(!project){
        const [[legacy]]=await conn.execute('SELECT * FROM projects WHERE github_repo_id IS NULL AND LOWER(TRIM(TRAILING "/" FROM github_url))=? LIMIT 1 FOR UPDATE',[`https://github.com/${repo.full_name.toLowerCase()}`]);
        if(legacy){project=legacy;locks=[...generatedFields,'status'];await conn.execute('UPDATE projects SET github_repo_id=? WHERE id=?',[repo.id,legacy.id]);}
      }
      if(project){
        const privateNow=repo.visibility!=='public';
        const mustSanitize=privateNow&&(project.source_visibility!=='private'||(json(tracking.generated_content)?.github_url));
        const updates=mustSanitize?{...result.generated,slug:privateSlug(),status:'draft',private_reviewed:false}:mergeGenerated(project,json(tracking.generated_content),result.generated,locks);
        if(privateNow&&project.private_reviewed&&!mustSanitize)for(const key of generatedFields)delete updates[key];
        if(mustSanitize)locks=[];
        // A private source is never upgraded to public automatically.
        updates.source_visibility=privateNow||project.source_visibility==='private'?'private':'public';
        if(updates.source_visibility==='private'){updates.github_url=null;updates.live_url=null;}
        if(result.decision==='exclude'&&!locks.includes('status'))updates.status='draft';
        const equivalent=(key,a,b)=>JSON.stringify(key==='technologies'?json(a):a??null)===JSON.stringify(key==='technologies'?json(b):b??null);
        const keys=Object.keys(updates).filter(k=>!equivalent(k,updates[k],project[k]));
        changeKind=keys.length?'updated':tracking.fingerprint!==result.fingerprint&&locks.length?'preserved':'unchanged';
        if(keys.length)await conn.execute(`UPDATE projects SET ${keys.map(k=>`${k}=?`).join(',')} WHERE id=?`,[...keys.map(k=>encode(updates[k])),project.id]);
      }else if(result.decision!=='exclude'){
        changeKind='created';
        const visibility=repo.visibility==='public'?'public':'private';
        const fields={...result.generated,github_repo_id:repo.id,source_visibility:visibility,private_reviewed:false,slug:visibility==='public'?await publicSlug(conn,result.generated.title):privateSlug(),status:result.decision==='include'?'published':'draft',featured:false};
        const keys=Object.keys(fields);
        await conn.execute(`INSERT INTO projects (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`,keys.map(k=>encode(fields[k])));
      }
      await conn.execute("UPDATE github_repositories SET sync_status='done',change_kind=?,decision=?,reason=?,generated_content=?,evidence=?,fingerprint=?,manual_fields=?,attempts=0,last_synced_at=NOW(3) WHERE repo_id=?",[changeKind,result.decision,result.reason,JSON.stringify(result.generated),JSON.stringify(result.evidence),result.fingerprint,JSON.stringify(locks),repo.id]);
      await conn.commit();
    }catch(error){await conn.rollback();throw error;}finally{conn.release();}
  }
}
export function safeError(error) {
  return /^GITHUB_[A-Z_]+$/.test(error?.code||'')?error.code:'GITHUB_IMPORT_FAILED';
}
