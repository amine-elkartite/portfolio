import './github-local-env.js';
import {execFileSync} from 'node:child_process';
import {writeFile,mkdir} from 'node:fs/promises';
process.env.GITHUB_TOKEN=execFileSync('gh',['auth','token'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const {GitHubSync}=await import('../services/github-sync.js');
const {pool}=await import('../config/database.js');
try{
 const sync=new GitHubSync();await sync.start({mode:process.argv.includes('--incremental')?'incremental':'full'});
 for(let n=0;n<1000;n++){
  const result=await sync.step();
  if(n%10===0)console.log(JSON.stringify({batch:n,phase:result.phase}));
  if(result.phase==='completed')break;
 }
 const report=await sync.status();
 await mkdir('.local-github',{recursive:true});
 await writeFile('.local-github/discovery-report.json',JSON.stringify(report,null,2),{mode:0o600});
 console.log(JSON.stringify(report.counts));
}finally{await pool.end();}
