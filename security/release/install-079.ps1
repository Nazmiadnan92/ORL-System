#Requires -Version 7.4
param([switch]$CheckLocalOnly)
$ErrorActionPreference='Stop'
$bin=Join-Path $env:ProgramFiles 'PostgreSQL/19/bin'
if(!(Test-Path -LiteralPath (Join-Path $bin 'psql.exe'))){
 $bin=Join-Path $env:ProgramFiles 'PostgreSQL/18/bin'
}
foreach($tool in @('psql.exe','pg_dump.exe','pg_restore.exe')){
 if(!(Test-Path -LiteralPath (Join-Path $bin $tool))){throw "PostgreSQL tool missing: $tool"}
}
$migration=Join-Path $PSScriptRoot '../../supabase/079_clear_management.sql'
$ca=Join-Path $PSScriptRoot '../../../ic-encryption-package-b/certs/supabase-prod-ca-2021.crt'
$backupFolder=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'ORL-Private-Backups'
$oldPassword=$env:PGPASSWORD

function Test-Migration {
 $sql=[IO.File]::ReadAllText((Resolve-Path -LiteralPath $migration).Path).Replace("`r`n","`n")
 $digest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($sql)))
 if($digest -cne '774200AC7225EC9F6CE721754C8652B38CFB4308F7826D98F1F633F788B40C54'){
  throw 'Reviewed migration 079 changed.'
 }
}

function Get-ClearState {
 $sql=@'
with state as (
 select
  (select md5(replace(prosrc,chr(13),'')) from pg_proc
   where oid=to_regprocedure('public.orl_clear_slot_checked(uuid,uuid,uuid)') and prosecdef
   and proconfig @> array['search_path=public, extensions']
   and not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('authenticated',oid,'EXECUTE')) as clear,
  to_regclass('orl_private.ot_clear_history') as history_table,
  to_regprocedure('public.orl_db_clear_history(uuid)') as read_fn,
  to_regprocedure('public.orl_db_restore_cleared_case(uuid,uuid,uuid)') as restore_fn
)
select case
 when clear='de1a33e33a8da63d3718f62d31158e02' and history_table is null and read_fn is null and restore_fn is null then 'BASELINE'
 when clear='d81fc7bdaff8988ee9d9c6ae4fd54f0e'
  and exists(select 1 from pg_class where oid=history_table and relrowsecurity
   and not has_table_privilege('anon',oid,'SELECT') and not has_table_privilege('authenticated',oid,'SELECT'))
  and exists(select 1 from pg_proc where oid=read_fn and prosecdef and proconfig @> array['search_path=""']
   and md5(replace(prosrc,chr(13),''))='ce46bba165ee15ed738c1df09a04dd13' and has_function_privilege('anon',oid,'EXECUTE'))
  and exists(select 1 from pg_proc where oid=restore_fn and prosecdef and proconfig @> array['search_path=""']
   and md5(replace(prosrc,chr(13),''))='c609996a16e6e8d0c056690f6d7166b9' and has_function_privilege('anon',oid,'EXECUTE'))
  then 'INSTALLED'
 else 'UNRECOGNIZED' end from state;
'@
 $state=$sql | & "$bin/psql.exe" -XAtw --dbname=$connection -v ON_ERROR_STOP=1
 if($LASTEXITCODE-ne0){throw 'Could not check migration 079.'}
 return $state
}

try {
 Test-Migration
 . (Join-Path $PSScriptRoot 'Test-OrlReviewedCa.ps1')
 Test-OrlReviewedCa -Path $ca -ExpectedDerSha256 '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA'
 if($CheckLocalOnly){Write-Host 'PASS: checked reviewed SQL and TLS certificate.';return}
 $cap=(Resolve-Path -LiteralPath $ca).Path.Replace('\','/').Replace("'","\'")
 $connection="host=aws-0-ap-southeast-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.imrfmilqehcrvassuvuw sslmode=verify-full sslrootcert='$cap' connect_timeout=20"
 Write-Host 'ORL OMS / 079: Clear Management. Private backup first.'
 $secure=Read-Host 'Enter DATABASE password (hidden)' -AsSecureString
 if($secure -isnot [Security.SecureString]){throw 'A secure password prompt is required.'}
 try{$env:PGPASSWORD=[Net.NetworkCredential]::new('',$secure).Password}finally{$secure.Dispose()}
 if(!$env:PGPASSWORD){throw 'Database password is required.'}
 $state=Get-ClearState
 if($state -ceq 'INSTALLED'){Write-Host 'SUCCESS: 079 already installed and verified.' -ForegroundColor Green;return}
 if($state -cne 'BASELINE'){throw 'Current database differs from the reviewed baseline. Nothing installed.'}
 New-Item -ItemType Directory -Force -Path $backupFolder | Out-Null
 $stamp=Get-Date -Format 'yyyyMMdd-HHmmss-fff'
 $backup=Join-Path $backupFolder "ORL-before-079-$stamp.dump"
 Write-Host 'Creating and checking private backup...'
 & "$bin/pg_dump.exe" --dbname=$connection --format=custom --file="$backup.partial" --no-password
 if($LASTEXITCODE-ne0){throw 'Backup failed. Nothing installed.'}
 & "$bin/pg_restore.exe" --list "$backup.partial" | Out-Null
 if($LASTEXITCODE-ne0){throw 'Backup archive check failed. Nothing installed.'}
 Move-Item -LiteralPath "$backup.partial" -Destination $backup
 if((Read-Host 'Type INSTALL 079')-cne'INSTALL 079'){throw 'Cancelled before installation.'}
 Test-Migration
 & "$bin/psql.exe" -Xw --dbname=$connection -v ON_ERROR_STOP=1 -f $migration
 if($LASTEXITCODE-ne0){throw 'Installation stopped. Review the result before retrying.'}
 if((Get-ClearState) -cne 'INSTALLED'){throw 'Post-install verification failed. Review before retrying.'}
 Write-Host 'SUCCESS: 079 installed and verified.' -ForegroundColor Green
}catch {
 Write-Host ('STOP: '+$_.Exception.Message) -ForegroundColor Red
 exit 1
}finally {
 $env:PGPASSWORD=$oldPassword
}
