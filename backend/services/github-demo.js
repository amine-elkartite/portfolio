import {lookup} from 'node:dns/promises';
import https from 'node:https';
import {isIP} from 'node:net';
export function publicAddress(address) {
  if(isIP(address)===6)return /^[23][0-9a-f]{3}:/i.test(address);
  if(isIP(address)!==4)return false;
  const [a,b]=address.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&[0,168].includes(b)||a===100&&b>=64&&b<=127||a===198&&[18,19,51].includes(b)||a===203&&b===0);
}
export function demoURL(value) {
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&['vercel.app','netlify.app','github.io','pages.dev'].some(d=>u.hostname.endsWith('.'+d))?u:null;}catch{return null;}
}
export async function verifyDemo(value) {
  const url=demoURL(value);if(!url)return null;
  try{
    const addresses=await lookup(url.hostname,{all:true});if(!addresses.length||!addresses.every(a=>publicAddress(a.address)))return null;
    const target=addresses[0];
    const ok=await new Promise(resolve=>{
      const req=https.request(url,{method:'HEAD',timeout:4000,lookup:(_host,_opts,cb)=>cb(null,target.address,target.family)},res=>{res.resume();resolve(res.statusCode>=200&&res.statusCode<300);});
      req.on('timeout',()=>req.destroy());req.on('error',()=>resolve(false));req.end();
    });
    return ok?url.href:null;
  }catch{return null;}
}
