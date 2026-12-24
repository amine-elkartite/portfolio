import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {databaseConfig,pool} from '../config/database.js';
// Writes temporary rows: only ever runs against a database whose name ends in _test.
const skip=databaseConfig.database.endsWith('_test')?false:'DB_NAME must end with _test';
after(()=>pool.end());
const marker='compat-'+Date.now();
const rejects=(promise,...codes)=>assert.rejects(promise,error=>{assert.ok(codes.includes(error.code)||codes.includes(error.errno),`${error.code} ${error.errno}`);return true;});
test('schema has every table, foreign key and unique index',{skip},async()=>{
 const [tables]=await pool.query('SELECT TABLE_NAME n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY 1');
 assert.deepEqual(tables.map(r=>r.n).sort(),['clients','github_repositories','github_sync_state','invoices','messages','page_seo','projects','quotes','seo_settings','services','settings','skills','tasks','users']);
 const [fks]=await pool.query("SELECT TABLE_NAME t,DELETE_RULE r FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() ORDER BY 1");
 assert.deepEqual(fks.map(r=>[r.t,r.r]),[['invoices','SET NULL'],['quotes','SET NULL']]);
 const [unique]=await pool.query("SELECT TABLE_NAME t,COLUMN_NAME c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND NON_UNIQUE=0 AND INDEX_NAME<>'PRIMARY' ORDER BY 1");
 assert.deepEqual(unique.map(r=>r.t+'.'+r.c).sort(),['invoices.number','page_seo.page_key','projects.github_repo_id','projects.slug','quotes.number','users.email']);
});
test('foreign keys, checks, enums, decimals, dates and rollback behave like MySQL',{skip},async()=>{
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [{insertId:client}]=await conn.execute('INSERT INTO clients (name,email) VALUES (?,?)',[marker,'a@example.com']);
  const [{insertId:quote}]=await conn.execute('INSERT INTO quotes (number,client_id,title,amount,due_date) VALUES (?,?,?,?,?)',[marker,client,'Été مرحبا 🚀',1234567.89,'2026-02-28']);
  const [[row]]=await conn.execute("SELECT title,amount,DATE_FORMAT(due_date,'%Y-%m-%d') due FROM quotes WHERE id=?",[quote]);
  assert.deepEqual({...row},{title:'Été مرحبا 🚀',amount:1234567.89,due:'2026-02-28'});
  await conn.execute('DELETE FROM clients WHERE id=?',[client]);
  const [[orphan]]=await conn.execute('SELECT client_id FROM quotes WHERE id=?',[quote]);assert.equal(orphan.client_id,null);
  await conn.rollback();
  const [left]=await conn.execute('SELECT id FROM quotes WHERE number=?',[marker]);assert.equal(left.length,0);
 }finally{await conn.rollback();conn.release();}
 await rejects(pool.execute('INSERT INTO quotes (number,client_id,title) VALUES (?,?,?)',[marker,4294967295,'x']),'ER_NO_REFERENCED_ROW_2');
 await rejects(pool.execute('INSERT INTO skills (name,category,percentage) VALUES (?,?,?)',[marker,'x',101]),'ER_CHECK_CONSTRAINT_VIOLATED',3819);
 await rejects(pool.execute('INSERT INTO quotes (number,title,amount) VALUES (?,?,?)',[marker,'x',-1]),'ER_CHECK_CONSTRAINT_VIOLATED',3819);
 await rejects(pool.execute('INSERT INTO tasks (title,status) VALUES (?,?)',[marker,'nope']),'WARN_DATA_TRUNCATED','ER_TRUNCATED_WRONG_VALUE_FOR_FIELD',1265);
});
test('ids stay sequential across connections',{skip},async()=>{
 const ids=[];
 try{for(let i=0;i<6;i++){const conn=await pool.getConnection();const [r]=await conn.execute('INSERT INTO tasks (title) VALUES (?)',[marker]);ids.push(r.insertId);conn.destroy();}
  assert.deepEqual(ids,ids.map((_,i)=>ids[0]+i));
 }finally{await pool.execute('DELETE FROM tasks WHERE title=?',[marker]);}
});
test('named locks exclude other connections',{skip},async()=>{
 const a=await pool.getConnection(),b=await pool.getConnection();
 try{const [[x]]=await a.query('SELECT GET_LOCK(?,1) l',[marker]);const [[y]]=await b.query('SELECT GET_LOCK(?,1) l',[marker]);assert.equal(x.l,1);assert.equal(y.l,0);
  await a.query('SELECT RELEASE_LOCK(?)',[marker]);const [[z]]=await b.query('SELECT GET_LOCK(?,1) l',[marker]);assert.equal(z.l,1);await b.query('SELECT RELEASE_LOCK(?)',[marker]);
 }finally{a.release();b.release();}
});
