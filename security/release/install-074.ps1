#Requires -Version 7.4
param([switch]$CheckLocalOnly)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$migration=Join-Path $repo 'supabase/074_correct_ot_date.sql'
$ca=Join-Path $PSScriptRoot '../../../ic-encryption-package-b/certs/supabase-prod-ca-2021.crt'
$bin='C:\Program Files\PostgreSQL\19\bin'
if(!(Test-Path -LiteralPath (Join-Path $bin 'psql.exe'))){$bin='C:\Program Files\PostgreSQL\18\bin'}
$previousPassword=$env:PGPASSWORD
$expectedSource='bcd472eb3deec8a23234c1778ac8686d'

function Test-ReviewedMigration {
 $source=[IO.File]::ReadAllText($migration).Replace("`r`n","`n")
 $hash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($source)))
 if($hash -cne 'F1BAA9FDD51B553305A5035F83EE11DEE9E4D232EADDB628A1D05FFCDB7D5EFF'){throw 'Reviewed migration 074 changed.'}
}

function Get-InstalledState {
 $sql=@'
select case when count(*)=0 then 'ABSENT'
 when count(*)=1 and bool_and(p.oid=to_regprocedure('public.orl_ic_correct_ot_date(uuid,uuid,uuid,uuid,date,date,text,uuid,timestamptz)')
   and p.prosecdef and p.proconfig @> array['search_path=""']
   and not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE')
   and has_function_privilege('service_role',p.oid,'EXECUTE')) then max(md5(replace(p.prosrc,chr(13),'')))
 else 'UNREVIEWED' end
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='orl_ic_correct_ot_date';
'@
 $state=$sql | & "$bin\psql.exe" -XAtw --dbname=$connection -v ON_ERROR_STOP=1
 if($LASTEXITCODE-ne0){throw 'Could not verify the status of migration 074.'}
 return $state
}

try {
 foreach($tool in @('psql.exe','pg_dump.exe','pg_restore.exe')){
  if(!(Test-Path -LiteralPath (Join-Path $bin $tool))){throw "PostgreSQL tool missing: $tool"}
 }
 Test-ReviewedMigration
 . (Join-Path $PSScriptRoot 'Test-OrlReviewedCa.ps1')
 Test-OrlReviewedCa -Path $ca -ExpectedDerSha256 '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA'
 if($CheckLocalOnly){Write-Host 'PASS: reviewed migration and TLS certificate.';return}
 $certificatePath=(Resolve-Path -LiteralPath $ca).Path.Replace('\','/').Replace("'","\'")
 $connection="host=aws-0-ap-southeast-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.imrfmilqehcrvassuvuw sslmode=verify-full sslrootcert='$certificatePath' connect_timeout=20"
 Write-Host 'ORL / 074: Correct OT Date. Private backup first.'
 $secure=Read-Host 'Enter DATABASE password (hidden)' -AsSecureString
 try{$env:PGPASSWORD=[Net.NetworkCredential]::new('',$secure).Password}finally{$secure.Dispose()}
 if(!$env:PGPASSWORD){throw 'Database password is required.'}
 $state=Get-InstalledState
 if($state -ceq $expectedSource){Write-Host 'SUCCESS: 074 is already installed and verified.';return}
 if($state -cne 'ABSENT'){throw 'The correction function differs from the reviewed definition or permissions.'}
 $backupFolder=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'ORL-Private-Backups'
 New-Item -ItemType Directory -Force -Path $backupFolder | Out-Null
 $backup=Join-Path $backupFolder "ORL-before-074-$(Get-Date -Format 'yyyyMMdd-HHmmss-fff').dump"
 Write-Host 'Creating and checking private backup...'
 & "$bin\pg_dump.exe" --dbname=$connection --format=custom --file="$backup.partial" --no-password
 if($LASTEXITCODE-ne0){throw 'Backup failed. Nothing installed.'}
 & "$bin\pg_restore.exe" --list "$backup.partial" | Out-Null
 if($LASTEXITCODE-ne0){throw 'Backup archive check failed. Nothing installed.'}
 Move-Item -LiteralPath "$backup.partial" -Destination $backup
 if((Read-Host 'Type INSTALL 074')-cne'INSTALL 074'){throw 'Cancelled before installation.'}
 Test-ReviewedMigration
 & "$bin\psql.exe" -Xw --dbname=$connection -v ON_ERROR_STOP=1 -f $migration
 if($LASTEXITCODE-ne0){throw 'Installation stopped. Review the error before retrying.'}
 if((Get-InstalledState) -cne $expectedSource){throw 'Post-install verification failed. Review before retrying.'}
 Write-Host 'SUCCESS: 074 database installed and verified. Edge and website deployment are next.' -ForegroundColor Green
}catch{
 Write-Host ('STOP: '+$_.Exception.Message) -ForegroundColor Red
 exit 1
}finally{
 $env:PGPASSWORD=$previousPassword
}
