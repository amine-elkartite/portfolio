import './github-local-env.js';
import {readFile} from 'node:fs/promises';
import mysql from 'mysql2/promise';
const {pool,databaseConfig}=await import('../config/database.js');
if(!databaseConfig.database.endsWith('_test'))throw new Error('Local setup only runs against a *_test database.');
const bootstrap=mysql.createPool({...databaseConfig,database:undefined});
await bootstrap.query(`CREATE DATABASE IF NOT EXISTS \`${databaseConfig.database}\``);await bootstrap.end();
const {migrate}=await import('../scripts/migrate-github.js');
const {default:bcrypt}=await import('bcrypt');
try{
 const sql=await readFile(new URL('../../database/portfolio.sql',import.meta.url),'utf8');
 for(const statement of sql.split(/;\s*(?:\n|$)/).filter(s=>s.trim()))await pool.query(statement);
 await migrate();await migrate();
 await pool.execute('INSERT IGNORE INTO users (name,email,password,role) VALUES (?,?,?,?)',['Test Admin','amineelkartite@gmail.com',await bcrypt.hash(process.env.TEST_ADMIN_PASSWORD,12),'admin']);
 console.log('Isolated local database seeded; migration verified twice.');
}finally{await pool.end();}
