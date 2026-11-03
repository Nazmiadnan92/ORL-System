import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=new URL('../../',import.meta.url);
const path=p=>fileURLToPath(new URL(p,root));
const read=p=>readFileSync(path(p),'utf8').replace(/\r/g,'');
const installer='security/release/install-072.ps1';
const script=read(installer);
const pwsh=read('security/release/Pasang-072.cmd').match(/^"([^"]+pwsh\.exe)"/m)?.[1];

test('072 installation pins both inputs, checks baseline before backup, validates archive and requires exact confirmation; never restores or deploys',()=>{
 for(const file of ['supabase/072_cancer_case_flag.sql','security/release/audit-cancer-case.sql']){
  const sha=createHash('sha256').update(readFileSync(path(file))).digest('hex').toUpperCase();
  assert.ok(script.includes(sha));
 }
 const positions=['BASELINE_072_OK','pg_dump.exe','pg_restore.exe','Type INSTALL 072','-f $migration'].map(x=>script.indexOf(x));
 assert.ok(positions.every((n,i)=>n>=0&&(!i||n>positions[i-1])));
 assert.match(script,/sslmode=verify-full/);assert.match(script,/Read-Host [^\n]+ -AsSecureString/);
 assert.match(script,/Test-OrlReviewedCa -Path \$ca/);assert.match(script,/if\(\$alreadyInstalled\)\{\s+\$audit=Get-ValidatedAudit/);
 assert.doesNotMatch(script,/pg_restore\.exe[^\n]*(?:--dbname|-d\s)|functions\s+deploy|git\s+push/i);
 assert.match(script,/\$result\.\$name-isnot\[bool\]/);
 const audit=read('security/release/audit-cancer-case.sql');
 assert.match(audit,/^begin read only;/m);assert.match(audit,/^rollback;/m);
 assert.doesNotMatch(audit,/\b(?:insert into|update|delete from|truncate table)\s+public\./i);
 for(const k of ['request_flag','reviewed_writers','reviewed_read_restore','protected_dependencies','role_boundaries','browser_tables_closed','identity_protected','assignment_preserved']){
  assert.ok(script.includes("'"+k+"'")&&audit.includes("'"+k+"'"));
 }
});

test('072 rejects partial/unknown state; safe local release check needs neither password nor connection',t=>{
 if(!pwsh||!existsSync(pwsh)){t.skip('Pinned test PowerShell unavailable');return}
 assert.match(execFileSync(pwsh,['-NoProfile','-File',path(installer),'-CheckLocalOnly'],{encoding:'utf8',timeout:20000}),/no connection made/i);
 const state=script.slice(script.indexOf('function Get-InstallationState'),script.indexOf('\ntry {'));
 const input=[{has_flag:false,route_count:0},{has_flag:true,route_count:3},
  {has_flag:false,route_count:1},{has_flag:true,route_count:2},{has_flag:true,route_count:4},
  {has_flag:false,route_count:'0'},{has_flag:0,route_count:0},{has_flag:true,route_count:3,extra:true},{}];
 const command=state+"\n$ErrorActionPreference='Stop';$items='"+JSON.stringify(input)+"'|ConvertFrom-Json;foreach($i in $items){try{Get-InstallationState $i}catch{'REJECTED'}}";
 const out=execFileSync(pwsh,['-NoProfile','-Command',command],{encoding:'utf8',timeout:20000}).trim().split(/\r?\n/);
 assert.deepEqual(out,['BASELINE','INSTALLED',...Array(input.length-2).fill('REJECTED')]);
});
