import pg from 'pg';
import {readFileSync,readdirSync} from 'node:fs';
const db=new pg.Client({host:'127.0.0.1',port:55432,user:'postgres',password:'local-synthetic-only',database:'quran_release'});await db.connect();
const suites=readdirSync('tests').filter(n=>/^academic-substitution.*-assertions.sql$/.test(n)).sort().concat('safe-academic-deletion-assertions.sql','academic-lifecycle/release-assertions.sql');
let failed=0;
for(const file of suites){try{await db.query('begin');const result=await db.query(readFileSync('tests/'+file,'utf8'));console.log('PASS',file);for(const r of Array.isArray(result)?result:[result])for(const row of r.rows??[])if(row.qa)console.log(row.qa);}catch(e){failed++;console.error('FAIL',file,e.code,e.message);}finally{await db.query('rollback');}}
await db.end();if(failed)process.exitCode=1;
