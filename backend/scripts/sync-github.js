import {GitHubSync} from '../services/github-sync.js';
import {pool} from '../config/database.js';
// For a scheduler or a terminal: `npm run github:sync` (incremental) or `npm run github:sync -- --full`.
// Prints counts and stable error codes only, never repository names or credentials.
try {
  const sync=new GitHubSync();
  const started=await sync.start({mode:process.argv.includes('--full')?'full':'incremental'});
  console.log(JSON.stringify({phase:started.phase,mode:started.mode,resumed:Boolean(started.resumed)}));
  for(let n=0;n<10000;n++){
    const result=await sync.step();
    if(result.phase==='completed'){const {counts}=await sync.status();console.log(JSON.stringify({phase:'completed',...counts}));break;}
    if(n===9999)throw new Error('Step budget exceeded; rerun to resume.');
  }
}catch(error){console.error('GitHub synchronization stopped:',/^GITHUB_[A-Z_]+$/.test(error.code||'')?error.code:'SYNC_FAILED',error.retryAt?`retry after ${error.retryAt.toISOString()}`:'');process.exitCode=1;}
finally{await pool.end();}
