import {pool} from '../config/database.js';
import {generatedFields,json,canOverride} from './github-analysis.js';
const error=(message,status=409)=>Object.assign(new Error(message),{status});
const reopen="UPDATE github_sync_state SET phase='analyzing',finished_at=NULL WHERE id=1 AND phase IN ('completed','idle') AND run_id IS NOT NULL";
// Values that must never appear in a published private presentation.
export function privateDisclosure(project,repository) {
  const content=generatedFields.filter(k=>!['thumbnail','og_image'].includes(k)).map(k=>JSON.stringify(project[k]||'')).join(' ').toLowerCase();
  const privateName=repository.full_name.split('/').at(-1).toLowerCase();
  const spaced=privateName.replace(/[-_.]+/g,' ');
  if(content.includes(repository.full_name.toLowerCase())||(privateName.length>=4&&(content.includes(privateName)||content.includes(spaced))))return 'Retirez le nom ou l’identifiant du dépôt de la présentation privée.';
  if(/https?:\/\/|www\.|gh[pousr]_|github_pat_|-----begin .*private key|\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i.test(content))return 'Retirez les URL, adresses e-mail ou valeurs sensibles de la présentation privée.';
  return null;
}
export async function editImportedProject(id,changes) {
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    // Before `npm run db:migrate:github` the column is absent: treat every project as a manual one.
    const identity=await conn.execute('SELECT github_repo_id FROM projects WHERE id=?',[id]).then(([[row]])=>row,e=>{if(e.code==='ER_BAD_FIELD_ERROR')return null;throw e;});
    if(!identity?.github_repo_id){await conn.rollback();return false;}
    // Same lock order as sync/action transactions: repository, then project.
    const [[r]]=await conn.execute('SELECT * FROM github_repositories WHERE repo_id=? FOR UPDATE',[identity.github_repo_id]);
    const [[p]]=await conn.execute('SELECT * FROM projects WHERE id=? FOR UPDATE',[id]);
    if(!p||!r)throw error('Le projet a changé pendant la mise à jour : rechargez la page et réessayez.');
    const changed=generatedFields.filter(k=>k in changes&&JSON.stringify(k==='technologies'?json(p[k]):p[k]??null)!==JSON.stringify(changes[k]??null));
    if(changes.status==='published'&&p.status!=='published'&&(!r.available||r.excluded))throw error('Ce dépôt est indisponible ou exclu : synchronisez-le ou réintégrez-le avant de publier.');
    if(p.source_visibility==='private'){
      if(changes.github_url||changes.live_url)throw error('Un projet privé ne peut pas exposer d’URL de code source ou de démo.',422);
      if(changes.status==='published'&&(!p.private_reviewed||changed.length))throw error('Relisez et approuvez la présentation privée depuis Projets GitHub avant de la publier.');
      if(changed.length){changes.status='draft';changes.private_reviewed=false;}
      changes.github_url=null;changes.live_url=null;
    }
    const keys=Object.keys(changes);
    await conn.execute(`UPDATE projects SET ${keys.map(k=>`${k}=?`).join(',')} WHERE id=?`,[...keys.map(k=>typeof changes[k]==='object'&&changes[k]!==null?JSON.stringify(changes[k]):changes[k]),id]);
    const statusChanged='status' in changes&&changes.status!==p.status;
    await conn.execute('UPDATE github_repositories SET manual_fields=? WHERE repo_id=?',[JSON.stringify([...new Set([...(json(r.manual_fields)||[]),...changed,...(statusChanged?['status']:[])])]),p.github_repo_id]);
    await conn.commit();return true;
  }catch(e){await conn.rollback();throw e;}finally{conn.release();}
}
export async function retryFailed() {
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[state]]=await conn.query('SELECT run_id FROM github_sync_state WHERE id=1 FOR UPDATE');
    const [result]=await conn.execute("UPDATE github_repositories SET sync_status='queued' WHERE sync_status='failed' AND available=TRUE AND seen_run=?",[state?.run_id||'']);
    if(result.affectedRows)await conn.query(reopen);
    await conn.commit();return {queued:result.affectedRows};
  }catch(e){await conn.rollback();throw e;}finally{conn.release();}
}
export async function repositoryAction(repoId,action,acknowledge=false) {
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[r]]=await conn.execute('SELECT * FROM github_repositories WHERE repo_id=? FOR UPDATE',[repoId]);
    if(!r)throw error('Dépôt introuvable.',404);
    const [[p]]=await conn.execute('SELECT * FROM projects WHERE github_repo_id=? FOR UPDATE',[repoId]);
    if(action==='exclude'){
      await conn.execute("UPDATE github_repositories SET excluded=TRUE,decision='exclude',decision_override=NULL,reason='Exclu par l’administrateur.' WHERE repo_id=?",[repoId]);
      if(p)await conn.execute("UPDATE projects SET status='draft' WHERE id=?",[p.id]);
    }else if(action==='retry'||action==='include'){
      if(!r.available)throw error('Ce dépôt n’est plus accessible : lancez une synchronisation avant de réessayer.');
      if(action==='include'&&!canOverride(json(r.metadata)))throw error('Un dépôt vide ou désactivé ne peut pas être importé.',422);
      await conn.execute(`UPDATE github_repositories SET excluded=FALSE,sync_status='queued'${action==='include'?",decision_override='include'":''} WHERE repo_id=?`,[repoId]);
      await conn.query(reopen);
    }else{
      if(!p)throw error('Ce dépôt n’a pas encore de projet généré : relancez son import.');
      if(action==='publish'){
        if(!r.available||r.excluded)throw error('Un dépôt indisponible ou exclu ne peut pas être publié.');
        if(p.source_visibility==='private'){
          if(!acknowledge)throw error('Relisez l’aperçu et confirmez qu’il peut être divulgué.');
          const problem=privateDisclosure(p,r);if(problem)throw error(problem,422);
        }
        await conn.execute("UPDATE projects SET status='published',private_reviewed=? WHERE id=?",[p.source_visibility==='private',p.id]);
      }else if(action==='unpublish')await conn.execute("UPDATE projects SET status='draft' WHERE id=?",[p.id]);
      else if(action==='feature')await conn.execute('UPDATE projects SET featured=NOT featured WHERE id=?',[p.id]);
      else throw error('Action inconnue.',422);
    }
    if(['publish','unpublish'].includes(action))await conn.execute('UPDATE github_repositories SET manual_fields=? WHERE repo_id=?',[JSON.stringify([...new Set([...(json(r.manual_fields)||[]),'status'])]),repoId]);
    await conn.commit();
  }catch(e){await conn.rollback();throw e;}finally{conn.release();}
}
