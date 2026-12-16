import test from 'node:test';
import {testPowerShell as pwsh} from './test-powershell.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=new URL('../../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const normalize=text=>text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
const sha=value=>createHash('sha256').update(value).digest('hex').toUpperCase();
const quote=text=>"'"+text.replaceAll("'","''")+"'";
const manifestPath='security/release/edge-072-inputs.json',scriptPath='security/release/deploy-edge-072.ps1';
const migrationPath='supabase/072_cancer_case_flag.sql',auditPath='security/release/audit-cancer-case.sql';
const ref='imrfmilqehcrvassuvuw';
const keys=['request_flag','reviewed_writers','reviewed_read_restore','protected_dependencies','role_boundaries','browser_tables_closed','identity_protected','assignment_preserved'];
const reviewedCommit='feabf25236420118dedec3fe8ca88c5ab4934eea';
const git=(...args)=>execFileSync('git',args,{cwd:fileURLToPath(root),encoding:'utf8'});

test('072 Edge release manifest covers the originally reviewed deployment sources and local-only transitive imports; CLI and both DB/audit inputs are pinned',()=>{
 const manifestText=normalize(read(manifestPath)),manifest=JSON.parse(manifestText),script=normalize(read(scriptPath));
 assert.deepEqual([manifest.format,manifest.normalization,manifest.project_ref,manifest.function],['ORL-072-EDGE-INPUTS','UTF8-NO-BOM-LF',ref,'ic-requests']);
 assert.equal(manifest.files.length,14);assert.ok(script.includes(sha(manifestText)));
 const known=new Set(manifest.files.map(x=>x.path));
 const reviewedPaths=git('ls-tree','-r','--name-only',reviewedCommit,'--','supabase/config.toml','supabase/functions/_shared','supabase/functions/ic-requests');
 assert.deepEqual([...known].sort(),reviewedPaths.trim().split(/\r?\n/).sort());
 for(const entry of manifest.files){
   const src=git('show',reviewedCommit+':'+entry.path);assert.equal(sha(normalize(src)),entry.sha256,entry.path);
   assert.equal(sha(normalize(src.replace(/\r?\n/g,'\r\n'))),entry.sha256);
   for(const [,target] of src.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)){
     assert.ok(target.startsWith('.'));const url=new URL(target,new URL(entry.path,root));
     assert.ok(url.href.startsWith(root.href)&&known.has(decodeURIComponent(url.href.slice(root.href.length))),'Unreviewed dependency');
   }
 }
 assert.ok(script.includes(sha(readFileSync(new URL(migrationPath,root)))));
 assert.ok(script.includes(sha(readFileSync(new URL(auditPath,root)))));
 assert.match(script,/\$version='2\.119\.0'/);assert.match(script,/971F439CC4B774F43181593551E0E34E29F399D5E82CBE3508E87537EC13E29F/);
 assert.match(script,/Unreviewed Deno configuration/);assert.match(script,/Compare-Object \(\$known/);
 assert.doesNotMatch(script,/PENDING_REVIEWED_|secrets\s+(?:list|set|unset)|pg_dump|pg_restore|git\s+push|PGPASSWORD|SUPABASE_ACCESS_TOKEN/i);
});

test('072 Edge deployment requires exact project, explicit separate confirmation and fresh installation proof before the only dispatch',()=>{
 const script=normalize(read(scriptPath)),launcher=normalize(read('security/release/Pasang-Edge-072.cmd'));
 assert.match(launcher,/deploy-edge-072\.ps1/);assert.doesNotMatch(launcher,/install-|functions deploy/i);
 assert.match(script,/if\(\$PreflightOnly\).*No deployment was run/);
 assert.match(script,/\$orlProjects\|Where-Object\{\[string\]\$_\.id-eq\$orlProjectRef-or\[string\]\$_\.ref-eq\$orlProjectRef\}/);
 const prompt=script.indexOf("Read-Host 'Type DEPLOY 072 EDGE'"),dispatch=script.indexOf('functions deploy ic-requests');
 assert.ok(prompt>script.indexOf('if($PreflightOnly)')&&dispatch>prompt);
 assert.equal((script.match(/functions deploy/g)||[]).length,1);
 for(const required of ['Test-ReviewedEdgeInputs','Get-VerifiedInstallReport','Get-FileDigest $cli']){
  assert.ok(script.lastIndexOf(required,dispatch)>prompt,required+' must be rechecked after the prompt');
 }
 assert.match(script,/\$latestInstallation\.sha256-cne\$installationReport\.sha256/);
 assert.match(script,/functions deploy ic-requests --project-ref \$orlProjectRef --no-verify-jwt --workdir \$root/);
 assert.match(script,/ORL-072-EDGE-SANITIZED-REPORT/);
 for(const k of keys)assert.ok(script.includes("'"+k+"'"));
});

// Extract and run only pure validation functions. Do not launch the release script,
// read operator reports, invoke the Supabase CLI, or connect to a database/network.
test('072 local input verification rejects superseded sources and a changed manifest pin, and strictly parses the script',t=>{
 if(!pwsh){t.skip('PowerShell 7 unavailable (pwsh or ORL_TEST_PWSH)');return}
 const script=normalize(read(scriptPath)),validators=script.slice(script.indexOf('function Get-FileDigest'),script.indexOf('function Get-VerifiedInstallReport'));
 const command="$ErrorActionPreference='Stop';$t=$null;$er=$null;[System.Management.Automation.Language.Parser]::ParseFile("+
  quote(fileURLToPath(new URL(scriptPath,root)))+",[ref]$t,[ref]$er)|Out-Null;if($er.Count){throw 'Parse failed'};"+
  validators+'\n$root='+quote(fileURLToPath(root))+';$manifestFile='+quote(fileURLToPath(new URL(manifestPath,root)))+
  ';$manifestHash='+quote(sha(normalize(read(manifestPath))))+';$orlProjectRef='+quote(ref)+
  ';$migrationHash='+quote(sha(readFileSync(new URL(migrationPath,root))))+';$auditHash='+quote(sha(readFileSync(new URL(auditPath,root))))+
  ";try{Test-ReviewedEdgeInputs;throw 'Unexpectedly accepted current sources'}catch{if($_.Exception.Message -notlike 'Reviewed Edge input changed:*'){throw};'SUPERSEDED'};$manifestHash='NOT-PINNED';try{Test-ReviewedEdgeInputs;throw 'Unexpectedly accepted manifest'}catch{if($_.Exception.Message -ne 'Reviewed Edge input manifest changed.'){throw};'REJECTED'}";
 assert.deepEqual(execFileSync(pwsh,['-NoProfile','-Command',command],{encoding:'utf8',timeout:15000}).trim().split(/\r?\n/),['SUPERSEDED','REJECTED']);
});

test('072 sanitized report verification rejects stale, cross-project, cross-release, partial and falsified evidence (ms-MY locale)',t=>{
 if(!pwsh){t.skip('PowerShell 7 unavailable (pwsh or ORL_TEST_PWSH)');return}
 const script=normalize(read(scriptPath)),functions=script.slice(script.indexOf('function Get-FileDigest'),script.indexOf('function Test-ReviewedEdgeInputs'))+
   script.slice(script.indexOf('function Get-VerifiedInstallReport'),script.indexOf('\ntry {'));
 const migration=sha(readFileSync(new URL(migrationPath,root))),audit=sha(readFileSync(new URL(auditPath,root)));
 const fresh={format:'ORL-072-SANITIZED-REPORT',project_ref:ref,migration072_sha256:migration,audit_sha256:audit,checked_at:new Date().toISOString(),
   already_installed:false,backup_file:'ORL-before-072-20261103-100000-123.dump',backup_sha256:'A'.repeat(64),audit:Object.fromEntries(keys.map(x=>[x,true]))};
 const valid=[fresh,{...fresh,already_installed:true,backup_file:null,backup_sha256:null},{...fresh,checked_at:fresh.checked_at.replace('Z','1234Z')}];
 const invalid=[{project_ref:'test-project'},{format:'ORL-071-SANITIZED-REPORT'},{checked_at:new Date(Date.now()-25*3600000).toISOString()},
   {checked_at:new Date(Date.now()+15*60000).toISOString()},{checked_at:'11/03/2026'}, {checked_at:null},{migration072_sha256:'A'.repeat(64)},
   {audit_sha256:'B'.repeat(64)},{audit:{...fresh.audit,request_flag:false}},{audit:{...fresh.audit,reviewed_writers:'true'}},{audit:{...fresh.audit,unexpected:true}},
   {audit:{}},{backup_file:'../example.dump'},{backup_sha256:''},{already_installed:true},{already_installed:'false'}].map(x=>({...fresh,...x}));
 const folder=mkdtempSync(join(tmpdir(),'orl-072-edge-synthetic-'));
 try{
  const command="$ErrorActionPreference='Stop';[Threading.Thread]::CurrentThread.CurrentCulture=[Globalization.CultureInfo]::GetCultureInfo('ms-MY');"+
    functions+'\n$reportFolder='+quote(folder)+';$orlProjectRef='+quote(ref)+';$migrationHash='+quote(migration)+';$auditHash='+quote(audit)+
    ';$samples=[Console]::In.ReadToEnd() | ConvertFrom-Json;foreach($sample in $samples){'+
    "[IO.File]::WriteAllText((Join-Path $reportFolder 'ORL-072-report-test.json'),[string]$sample);try{Get-VerifiedInstallReport|Out-Null;'VALID'}catch{'REJECTED'}}";
  const result=execFileSync(pwsh,['-NoProfile','-NonInteractive','-Command',command],{input:JSON.stringify([...valid,...invalid].map(x=>JSON.stringify(x))),encoding:'utf8',timeout:15000});
  assert.deepEqual(result.trim().split(/\r?\n/),[...valid.map(()=>'VALID'),...invalid.map(()=>'REJECTED')]);
 }finally{
  if(dirname(resolve(folder))!==resolve(tmpdir())||!folder.includes('orl-072-edge-synthetic-'))throw Error('Unexpected cleanup target');
  rmSync(folder,{recursive:true,force:true});
 }
});
