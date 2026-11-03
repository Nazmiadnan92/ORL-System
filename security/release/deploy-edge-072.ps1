#Requires -Version 7.4
param([switch]$PreflightOnly)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$orlProjectRef='imrfmilqehcrvassuvuw';$version='2.119.0'
$cli=Join-Path $root ".tools\supabase-$version\supabase.exe"
$cliHash='971F439CC4B774F43181593551E0E34E29F399D5E82CBE3508E87537EC13E29F'
$manifestFile=Join-Path $PSScriptRoot 'edge-072-inputs.json'
$manifestHash='F106EC1BDDF982AED361BD914B74178AA264E9E06C521B9780BAF019A539381F'
$migrationHash='3657D8A4B5E9C672155B3902901A7D9D919975C3143CE13FDA3F5A4ABEABD38F'
$auditHash='8A46F8CE20E5AB6ADE810D408551605E531019656B5BD126785803E7C1D00170'
$reportFolder=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'ORL-Release-Reports'
function Get-FileDigest([string]$Path,[switch]$Normalize) {
 if($Normalize){
  $value=[IO.File]::ReadAllText($Path).Replace("`r`n","`n").Replace("`r","`n")
  return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($value)))
 }
 $stream=[IO.File]::OpenRead($Path);$sha=[Security.Cryptography.SHA256]::Create()
 try{return [Convert]::ToHexString($sha.ComputeHash($stream))}finally{$stream.Dispose();$sha.Dispose()}
}
function Test-ReviewedEdgeInputs {
 if((Get-FileDigest $manifestFile -Normalize)-cne$manifestHash){throw 'Reviewed Edge input manifest changed.'}
 $manifest=[IO.File]::ReadAllText($manifestFile)|ConvertFrom-Json
 if($manifest.format-cne'ORL-072-EDGE-INPUTS'-or$manifest.normalization-cne'UTF8-NO-BOM-LF' -or
  $manifest.project_ref-cne$orlProjectRef-or$manifest.function-cne'ic-requests'-or@($manifest.files).Count-ne14){throw 'Edge input manifest is invalid.'}
 $known=@($manifest.files|ForEach-Object{[string]$_.path})
 if(@($known|Sort-Object -Unique).Count-ne14){throw 'Edge input manifest contains duplicate paths.'}
 foreach($inputFile in $manifest.files){
  if($inputFile.path-notmatch'^supabase/(config\.toml|functions/(_shared/([a-z0-9-]+/)?[a-z0-9-]+\.mjs|ic-requests/index\.ts))$'){
   throw 'Unexpected Edge input path.'
  }
  if((Get-FileDigest (Join-Path $root $inputFile.path) -Normalize)-cne$inputFile.sha256){throw "Reviewed Edge input changed: $($inputFile.path)."}
 }
 $actual=@(Get-ChildItem -LiteralPath (Join-Path $root 'supabase/functions/_shared'),(Join-Path $root 'supabase/functions/ic-requests') -Recurse -File|
  ForEach-Object{[IO.Path]::GetRelativePath($root,$_.FullName).Replace('\','/')})+'supabase/config.toml'
 if(@(Compare-Object ($known|Sort-Object) ($actual|Sort-Object)).Count-ne0){throw 'Unreviewed Edge source or configuration file found.'}
 foreach($configDir in @($root,(Join-Path $root 'supabase'),(Join-Path $root 'supabase/functions'))){
  foreach($configName in @('deno.json','deno.jsonc','import_map.json','deno.lock')){
   if(Test-Path -LiteralPath (Join-Path $configDir $configName)){throw 'Unreviewed Deno configuration found.'}
  }
 }
 if((Get-FileDigest (Join-Path $root 'supabase/072_cancer_case_flag.sql'))-cne$migrationHash -or
  (Get-FileDigest (Join-Path $root 'security/release/audit-cancer-case.sql'))-cne$auditHash){throw 'Reviewed 072 migration or audit changed.'}
}
function Get-VerifiedInstallReport {
 # Read only the known sanitized report folder; never inspect backups or secrets.
 if(!(Test-Path -LiteralPath $reportFolder -PathType Container)){throw 'A successful 072 installation audit report is required.'}
 $reportFile=Get-ChildItem -LiteralPath $reportFolder -File -Filter 'ORL-072-report-*.json'|Sort-Object LastWriteTimeUtc -Descending|Select-Object -First 1
 if($null-eq$reportFile-or$reportFile.Length-gt16384-or($reportFile.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'A successful 072 installation audit report is required.'}
 $reportText=[IO.File]::ReadAllText($reportFile.FullName)
 $report=$reportText|ConvertFrom-Json
 if($report.format-cne'ORL-072-SANITIZED-REPORT'-or$report.project_ref-cne$orlProjectRef -or
  $report.migration072_sha256-cne$migrationHash-or$report.audit_sha256-cne$auditHash-or$report.already_installed-isnot[bool]){
  throw 'The installation report does not match this reviewed 072 release.'
 }
 if($report.already_installed){
  if($null-ne$report.backup_file-or$null-ne$report.backup_sha256){throw 'Already-installed audit contains unexpected backup metadata.'}
 }elseif($report.backup_file-isnot[string]-or$report.backup_sha256-isnot[string]-or
  $report.backup_file-cnotmatch'^ORL-before-072-\d{8}-\d{6}-\d{3}\.dump$'-or$report.backup_sha256-cnotmatch'^[A-F0-9]{64}$'){
  throw 'The fresh installation report is missing its private backup evidence.'
 }
 # ConvertFrom-Json may turn ISO timestamps into DateTime objects. Preserve the
 # original ISO string so locale-dependent DateTime formatting cannot break a fresh report.
 $reportJson=[Text.Json.JsonDocument]::Parse($reportText)
 try{$checkedText=$reportJson.RootElement.GetProperty('checked_at').GetString()}finally{$reportJson.Dispose()}
 $checked=[DateTimeOffset]::MinValue
 if($checkedText-notmatch'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,7})?Z$' -or
  -not[DateTimeOffset]::TryParse($checkedText,[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::None,[ref]$checked) -or
  $checked-lt[DateTimeOffset]::UtcNow.AddHours(-24)-or$checked-gt[DateTimeOffset]::UtcNow.AddMinutes(5)){
  throw 'A current installation audit is required. Run the 072 installer again to audit its installed state without repeating the migration.'
 }
 $checks=@('request_flag','reviewed_writers','reviewed_read_restore','protected_dependencies','role_boundaries','browser_tables_closed','identity_protected','assignment_preserved')
 if($null-eq$report.audit-or@(Compare-Object ($checks|Sort-Object) (@($report.audit.PSObject.Properties.Name)|Sort-Object)).Count-ne0){
  throw 'The installation audit report is incomplete.'
 }
 foreach($name in $checks){if($report.audit.$name-isnot[bool]-or$report.audit.$name-ne$true){throw 'The installation audit did not pass every required check.'}}
 return [pscustomobject]@{name=$reportFile.Name;sha256=(Get-FileDigest $reportFile.FullName)}
}
try {
 Test-ReviewedEdgeInputs
 $installationReport=Get-VerifiedInstallReport
 if(!(Test-Path -LiteralPath $cli)-or(Get-FileDigest $cli)-cne$cliHash){throw 'Pinned Supabase CLI unavailable or changed.'}
 $actualVersion=((& $cli --version 2>$null)-join'').Trim()
 if($LASTEXITCODE-ne0-or$actualVersion-cne$version){throw 'Pinned Supabase CLI version differs.'}
 $orlPreviousPreference=$ErrorActionPreference;$ErrorActionPreference='Continue'
 try{$orlProjectLines=@(& $cli projects list --output json 2>$null);$orlProjectExit=$LASTEXITCODE}
 finally{$ErrorActionPreference=$orlPreviousPreference}
 if($orlProjectExit-ne0){throw 'Supabase project access check failed. No deployment started.'}
 $orlProjects=@(($orlProjectLines-join[Environment]::NewLine)|ConvertFrom-Json)
 if(@($orlProjects|Where-Object{[string]$_.id-eq$orlProjectRef-or[string]$_.ref-eq$orlProjectRef}).Count-ne1){throw 'Exact production project access unavailable.'}
 if($PreflightOnly){Write-Host 'SUCCESS: reviewed 072 Edge preflight passed. No deployment was run.' -ForegroundColor Green;exit 0}
 Write-Host "072 database audit and exact project confirmed: $orlProjectRef" -ForegroundColor Yellow
 Write-Host 'Deploys the reviewed gateway only. Website, IC keys, database and release settings are not modified by this step.'
 if((Read-Host 'Type DEPLOY 072 EDGE')-cne'DEPLOY 072 EDGE'){throw 'Operator cancelled.'}
 Test-ReviewedEdgeInputs
 $latestInstallation=Get-VerifiedInstallReport
 if($latestInstallation.name-cne$installationReport.name-or$latestInstallation.sha256-cne$installationReport.sha256){throw 'Installation evidence changed after confirmation. Stop and review.'}
 if((Get-FileDigest $cli)-cne$cliHash){throw 'Pinned Supabase CLI changed after confirmation.'}
 $orlPreviousPreference=$ErrorActionPreference;$ErrorActionPreference='Continue'
 try{& $cli functions deploy ic-requests --project-ref $orlProjectRef --no-verify-jwt --workdir $root;$orlDeployExit=$LASTEXITCODE}
 finally{$ErrorActionPreference=$orlPreviousPreference}
 if($orlDeployExit-ne0){throw 'Edge deployment failed or its result is uncertain. Inspect deployed status before retrying.'}
 $stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
 [ordered]@{format='ORL-072-EDGE-SANITIZED-REPORT';project_ref=$orlProjectRef;function='ic-requests';
  completed_at=(Get-Date).ToUniversalTime().ToString('o');manifest_sha256=$manifestHash;installation_report=$installationReport.name;
  installation_report_sha256=$installationReport.sha256;cli_version=$version
 }|ConvertTo-Json -Depth 3|Set-Content -LiteralPath (Join-Path $reportFolder "ORL-072-edge-report-$stamp.json") -Encoding utf8NoBOM
 Write-Host 'SUCCESS: reviewed 072 protected gateway deployed. Verify it before website publication.' -ForegroundColor Green
}catch{Write-Host ('STOP: '+$_.Exception.Message) -ForegroundColor Red;exit 1}
