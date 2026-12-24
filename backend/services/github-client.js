export const PAGE_SIZE=25;
const API='https://api.github.com';
export class GitHubError extends Error {
  constructor(code,status=502,extra={}) { super(code); this.code=code; this.status=status; Object.assign(this,extra); }
}
// Codes that stop the whole run (resumable). Anything else fails only the repository being inspected.
export const FATAL_CODES=new Set(['GITHUB_AUTH_FAILED','GITHUB_RATE_LIMITED']);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export function rateLimitReset(headers,now=Date.now()) {
  const retryAfter=Number(headers.get('retry-after'));
  if(retryAfter>0)return new Date(now+retryAfter*1000);
  if(headers.get('x-ratelimit-remaining')==='0'){const reset=Number(headers.get('x-ratelimit-reset'));if(reset>0)return new Date(reset*1000);}
  return null;
}
export class GitHubClient {
  constructor({token=process.env.GITHUB_TOKEN,fetchImpl=fetch,signal,retries=2,backoff=400}={}) {
    if(!token)throw new GitHubError('GITHUB_TOKEN_REQUIRED',503);
    this.token=token;this.fetch=fetchImpl;this.signal=signal;this.retries=retries;this.backoff=backoff;
  }
  async get(path,{optional=false}={}) {
    if(!path.startsWith('/')||path.startsWith('//'))throw new GitHubError('INVALID_GITHUB_PATH');
    const url=new URL(path,API);if(url.origin!==API)throw new GitHubError('INVALID_GITHUB_PATH');
    let response;
    for(let attempt=0;;attempt++){
      try { response=await this.fetch(url,{headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${this.token}`,'X-GitHub-Api-Version':'2022-11-28'},redirect:'error',signal:this.signal||AbortSignal.timeout(12000)}); }
      catch(error) {
        // An aborted run budget is not worth retrying; a dropped connection is.
        if(attempt<this.retries&&error?.name!=='AbortError'&&error?.name!=='TimeoutError'&&!this.signal?.aborted){await wait(this.backoff*2**attempt);continue;}
        throw new GitHubError('GITHUB_NETWORK_ERROR');
      }
      if([500,502,503,504].includes(response.status)&&attempt<this.retries){await response.body?.cancel();await wait(this.backoff*2**attempt);continue;}
      break;
    }
    if(optional&&response.status===404)return null;
    if(response.status===401)throw new GitHubError('GITHUB_AUTH_FAILED',503);
    if(response.status===403||response.status===429){
      const retryAt=rateLimitReset(response.headers);
      await response.body?.cancel();
      if(retryAt||response.status===429)throw new GitHubError('GITHUB_RATE_LIMITED',503,{retryAt:retryAt||new Date(Date.now()+60000)});
      throw new GitHubError('GITHUB_ACCESS_DENIED',503);
    }
    if(response.status===409&&optional)return null;
    if(!response.ok)throw new GitHubError(response.status===404?'GITHUB_REPOSITORY_UNAVAILABLE':response.status===409?'GITHUB_REPOSITORY_EMPTY':'GITHUB_REQUEST_FAILED');
    const chunks=[];let size=0;
    for await(const chunk of response.body){size+=chunk.length;if(size>8_000_000)throw new GitHubError('GITHUB_RESPONSE_TOO_LARGE');chunks.push(chunk);}
    try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new GitHubError('GITHUB_INVALID_RESPONSE');}
  }
  me(){return this.get('/user');}
  repositories(page){return this.get(`/user/repos?visibility=all&affiliation=owner,collaborator,organization_member&sort=full_name&direction=asc&per_page=${PAGE_SIZE}&page=${page}`);}
  async inspect(repo,login) {
    const base=`/repos/${repo.full_name.split('/').map(encodeURIComponent).join('/')}`;
    const [tree,languages,readme,commits,releases]=await Promise.all([
      this.get(`${base}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`),
      this.get(`${base}/languages`),this.get(`${base}/readme`,{optional:true}),
      this.get(`${base}/commits?per_page=10`),this.get(`${base}/releases?per_page=5`)
    ]);
    const paths=(tree.tree||[]).filter(x=>x.type==='blob'&&!/(^|\/)(node_modules|vendor|dist|build|\.git|\.vite|coverage)\//i.test(x.path));
    const manifests=paths.filter(x=>/(^|\/)(package.json|composer.json|requirements.txt|pom.xml|pyproject.toml|pubspec.yaml|go.mod|Cargo.toml)$/.test(x.path)&&x.size<60000).slice(0,8);
    const sources=paths.filter(x=>/(^|\/)(routes?\.[jt]s|web.php|api.php|app\.(py|[jt]s)|main.py|server\.[jt]s)$/.test(x.path)&&x.size<60000).slice(0,4);
    const files=await Promise.all([...manifests,...sources].map(async file=>{
      const data=await this.get(`${base}/contents/${file.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(repo.default_branch)}`);
      return {path:file.path,text:data?.encoding==='base64'?Buffer.from(data.content,'base64').toString('utf8').slice(0,40000):''};
    }));
    return {treeSha:tree.sha,paths:paths.map(x=>x.path),truncated:Boolean(tree.truncated),languages,readme:readme?.encoding==='base64'?Buffer.from(readme.content,'base64').toString('utf8').slice(0,20000):'',files,
      head:commits[0]?.sha||'',ownCommits:commits.filter(c=>c.author?.login===login).length,
      releaseCount:releases.filter(r=>!r.draft&&!r.prerelease).length,
      // Sizes only: whether an image is a real screenshot is decided by the README that displays it.
      imageSizes:Object.fromEntries(paths.filter(x=>/\.(png|jpe?g|webp|gif)$/i.test(x.path)).slice(0,500).map(x=>[x.path,x.size]))};
  }
}
