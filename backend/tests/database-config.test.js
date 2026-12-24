import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const module=new URL('../config/database.js',import.meta.url).href;
// Runs in an empty folder-independent process so no real .env value is loaded.
function load(env){
 const code=`const m=await import(${JSON.stringify(module)});const {password,...config}=m.databaseConfig;console.log('CONFIG'+JSON.stringify(config));await m.pool.end();`;
 const out=execFileSync(process.execPath,['--input-type=module','-e',code],{cwd:fileURLToPath(new URL('.',import.meta.url)),env:{PATH:process.env.PATH,...env},encoding:'utf8'});
 return JSON.parse(out.split('CONFIG')[1]);
}
const tidb='gateway01.eu-central-1.prod.aws.tidbcloud.com';
test('TiDB Cloud always verifies the certificate and hostname',()=>{
 for(const DB_SSL_MODE of ['','REQUIRED','VERIFY_CA','VERIFY_IDENTITY']){
  const {ssl}=load({DB_HOST:tidb,DB_PORT:'4000',DB_SSL_MODE});
  assert.equal(ssl.rejectUnauthorized,true,DB_SSL_MODE);assert.equal(ssl.verifyIdentity,true,DB_SSL_MODE);assert.equal(ssl.minVersion,'TLSv1.2');
 }
});
test('other hosts keep their configured TLS behaviour for rollback',()=>{
 assert.equal(load({DB_HOST:'127.0.0.1'}).ssl,undefined);
 assert.equal(load({DB_HOST:'db.example.aivencloud.com'}).ssl.rejectUnauthorized,false);
 assert.equal(load({DB_HOST:'db.example.com',DB_SSL_MODE:'VERIFY_IDENTITY'}).ssl.verifyIdentity,true);
});
test('pool is smaller on Vercel and can be overridden',()=>{
 assert.equal(load({VERCEL:'1'}).connectionLimit,5);
 assert.equal(load({}).connectionLimit,10);
 assert.equal(load({VERCEL:'1',DB_CONNECTION_LIMIT:'3'}).connectionLimit,3);
});
