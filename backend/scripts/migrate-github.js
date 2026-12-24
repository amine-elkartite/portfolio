import {pool} from '../config/database.js';
// Additive and repeatable on MySQL, MariaDB and TiDB. Never seeds, rewrites or deletes portfolio data.
async function addColumns(db,table,columns) {
  const [existing]=await db.query(`SHOW COLUMNS FROM ${table}`);
  const names=new Set(existing.map(c=>c.Field));
  const added=[];
  for(const [name,definition] of Object.entries(columns))if(!names.has(name)){await db.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);added.push(`${table}.${name}`);}
  return added;
}
async function addIndex(db,table,name,definition) {
  const [indexes]=await db.query(`SHOW INDEX FROM ${table}`);
  if(indexes.some(i=>i.Key_name===name))return [];
  await db.query(`ALTER TABLE ${table} ADD ${definition}`);return [`${table}.${name}`];
}
export async function migrate(db=pool) {
  const changes=[];
  changes.push(...await addColumns(db,'projects',{github_repo_id:'BIGINT UNSIGNED NULL',source_visibility:"VARCHAR(16) NOT NULL DEFAULT 'manual'",private_reviewed:'BOOLEAN NOT NULL DEFAULT FALSE'}));
  changes.push(...await addIndex(db,'projects','github_repo_unique','UNIQUE INDEX github_repo_unique (github_repo_id)'));
  await db.query(`CREATE TABLE IF NOT EXISTS github_repositories (
    repo_id BIGINT UNSIGNED PRIMARY KEY, full_name VARCHAR(255) NOT NULL, owner VARCHAR(100) NOT NULL,
    visibility VARCHAR(16) NOT NULL, metadata JSON NOT NULL, seen_run CHAR(36),
    sync_status VARCHAR(24) NOT NULL DEFAULT 'queued', decision VARCHAR(24) NOT NULL DEFAULT 'review',
    reason VARCHAR(500), change_kind VARCHAR(24) NOT NULL DEFAULT 'pending', excluded BOOLEAN NOT NULL DEFAULT FALSE, available BOOLEAN NOT NULL DEFAULT TRUE,
    generated_content JSON, evidence JSON, manual_fields JSON, fingerprint VARCHAR(64),
    last_synced_at DATETIME(3), INDEX(seen_run, sync_status)
  )`);
  changes.push(...await addColumns(db,'github_repositories',{change_kind:"VARCHAR(24) NOT NULL DEFAULT 'pending'",decision_override:'VARCHAR(16) NULL',attempts:'INT UNSIGNED NOT NULL DEFAULT 0',last_error_at:'DATETIME(3) NULL'}));
  changes.push(...await addIndex(db,'github_repositories','github_repo_status','INDEX github_repo_status (sync_status)'));
  await db.query(`CREATE TABLE IF NOT EXISTS github_sync_state (
    id TINYINT PRIMARY KEY, run_id CHAR(36), phase VARCHAR(24) NOT NULL DEFAULT 'idle',
    page INT NOT NULL DEFAULT 1, login VARCHAR(100), started_at DATETIME(3), finished_at DATETIME(3),
    lease_token CHAR(36), lease_until DATETIME(3), last_error VARCHAR(100)
  )`);
  changes.push(...await addColumns(db,'github_sync_state',{mode:"VARCHAR(12) NOT NULL DEFAULT 'incremental'",retry_at:'DATETIME(3) NULL'}));
  await db.query('INSERT IGNORE INTO github_sync_state (id) VALUES (1)');
  await db.query(`CREATE TABLE IF NOT EXISTS github_sync_runs (
    run_id CHAR(36) PRIMARY KEY, mode VARCHAR(12) NOT NULL, status VARCHAR(16) NOT NULL,
    started_at DATETIME(3) NOT NULL, finished_at DATETIME(3),
    discovered INT UNSIGNED NOT NULL DEFAULT 0, analyzed INT UNSIGNED NOT NULL DEFAULT 0,
    skipped INT UNSIGNED NOT NULL DEFAULT 0, failed INT UNSIGNED NOT NULL DEFAULT 0,
    error VARCHAR(100), INDEX(started_at)
  )`);
  return changes;
}
// Public pages and the sitemap work before migration; the GitHub admin needs these tables.
export async function githubSchemaReady(db=pool) {
  const [rows]=await db.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('github_repositories','github_sync_state','github_sync_runs')");
  if(rows.length<3)return false;
  const [columns]=await db.query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND ((TABLE_NAME='github_repositories' AND COLUMN_NAME='decision_override') OR (TABLE_NAME='github_sync_state' AND COLUMN_NAME='retry_at') OR (TABLE_NAME='projects' AND COLUMN_NAME='source_visibility'))");
  return columns.length===3;
}
if(process.argv[1] && import.meta.url === new URL(process.argv[1],'file:').href) {
  try {
    const {databaseDiagnostics}=await import('../config/database.js');
    console.log(`Migrating ${databaseDiagnostics.database} on ${databaseDiagnostics.host} (TLS: ${databaseDiagnostics.sslMode}).`);
    const changes=await migrate();
    console.log(changes.length?`Applied: ${changes.join(', ')}.`:'Schema already up to date.','Existing projects preserved.');
  }
  catch(error) { console.error('Migration failed:',error.code||error.name); process.exitCode=1; }
  finally { await pool.end(); }
}
