param(
  [Parameter(Mandatory)][string]$PostgresBin,
  [Parameter(Mandatory)][string]$DataDirectory
)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$qaRoot=(Resolve-Path -LiteralPath (Join-Path $repo '.local-postgres')).Path
$data=(Resolve-Path -LiteralPath $DataDirectory).Path
if(!$data.StartsWith($qaRoot+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){
  throw 'A disposable ORL QA directory is required.'
}
$psql=Join-Path $PostgresBin 'psql.exe'
$argsLocal=@('-X','-qAtw','-h','127.0.0.1','-p','55461','-U','orl_test_owner','-d','postgres','-v','ON_ERROR_STOP=1')
$actual=& $psql @argsLocal -c "select current_setting('data_directory') where session_user='orl_test_owner' and inet_server_addr()='127.0.0.1'::inet and inet_server_port()=55461"
if($LASTEXITCODE-ne0 -or !$actual -or (Resolve-Path -LiteralPath $actual).Path -ne $data){throw 'Wrong local QA server.'}

$oldDatabase=$env:ORL_IC_TEST_DATABASE
$oldPsql=$env:ORL_IC_TEST_PSQL
$oldPort=$env:ORL_IC_TEST_PORT
$oldC7=$env:ORL_IC_TEST_C7
try {
  $env:ORL_IC_TEST_PSQL=$psql
  $env:ORL_IC_TEST_PORT='55461'
  $env:ORL_IC_TEST_C7='1'
  $suffix=[guid]::NewGuid().ToString('N')
  $releases=@(
    @{Database="orl_day_note_test_$suffix";Test='day-notes-integration.test.mjs';Migration='070_ot_day_notes.sql'},
    @{Database="orl_pending_assign_test_$suffix";Test='pending-assignment-integration.test.mjs';Migration='071_pending_request_assignment.sql'},
    @{Database="orl_cancer_test_$suffix";Test='cancer-case-integration.test.mjs';Migration='072_cancer_case_flag.sql'}
  )
  foreach($release in $releases){
    & $psql @argsLocal -c "CREATE DATABASE $($release.Database) TEMPLATE postgres;" | Out-Null
    if($LASTEXITCODE-ne0){throw "Unable to create test database: $($release.Database)"}
    # The cloned database has a different OID/name. Use the supported recovery
    # function to register its local identity and rotate stale synthetic sessions.
    $cloneArgs=@('-X','-qAtw','-h','127.0.0.1','-p','55461','-U','orl_test_owner','-d',$release.Database,'-v','ON_ERROR_STOP=1')
    $recovery=& $psql @cloneArgs -c "select public.orl_ic_c1_finalize_full_dump_recovery((select generation from orl_private.c1_restore_generation where singleton),'ROTATE C1 GENERATION AND INVALIDATE SESSIONS',false)->>'status';"
    if($LASTEXITCODE-ne0 -or $recovery-ne'READY'){throw "Test clone recovery failed: $($release.Database)"}
    $env:ORL_IC_TEST_DATABASE=$release.Database
    & node --test (Join-Path $PSScriptRoot $release.Test)
    if($LASTEXITCODE-ne0){throw "Integration failed: $($release.Test)"}
    & $psql @argsLocal -f (Join-Path (Join-Path $repo 'supabase') $release.Migration) | Out-Null
    if($LASTEXITCODE-ne0){throw "Local migration failed: $($release.Migration)"}
  }
  & $psql @argsLocal -f (Join-Path $repo 'supabase/073_staff_scheduled_patient_search.sql') | Out-Null
  if($LASTEXITCODE-ne0){throw 'Local migration 073 failed.'}
  $fixture=Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'fixtures/staff-scheduled-search-073.sql')
  ("begin;"+[Environment]::NewLine+$fixture+[Environment]::NewLine+"rollback;") | & $psql @argsLocal | Out-Null
  if($LASTEXITCODE-ne0){throw 'Staff patient search integration failed.'}
  Write-Output 'PASS: Staff scheduled patient search (073).'
  # Later fixtures have explicit disposable-database name restrictions.
  # Each clone is registered with its own recovery identity before use.
  $groups=@(
    @{Database="orl_correct_date_qa_$suffix";Template='postgres';Releases=@(
      @{Migration='074_correct_ot_date.sql';Fixtures=@('correct-ot-date-074.sql')})},
    @{Database="orl_ot_pilot_qa_$suffix";Template="orl_correct_date_qa_$suffix";Releases=@(
      @{Migration='075_webmaster_ot_list_pilot.sql';Fixtures=@('ot-list-pilot-075.sql')},
      @{Migration='076_ot_list_excel_layout.sql';Fixtures=@('ot-list-layout-076.sql')},
      @{Migration='077_ot_list_clock_time.sql';Fixtures=@('ot-list-clock-077.sql')},
      @{Migration='078_webmaster_ot_list_full_ic_print.sql';Fixtures=@('ot-list-print-078.sql')})},
    @{Database="orl_admin_ot_080_$suffix";Template="orl_ot_pilot_qa_$suffix";Releases=@(
      @{Migration='079_clear_management.sql';Fixtures=@('clear-management-079.sql')},
      @{Migration='080_admin_browser_ot_list.sql';Fixtures=@('admin-browser-ot-list-080.sql')},
      @{Migration='081_staff_date_requests_and_ot_actions.sql';Fixtures=@('staff-date-request-and-movement-081.sql')},
      @{Migration='082_restrict_legacy_function_public_grants.sql';Fixtures=@('function-grants-082.sql')},
      @{Migration='083_staff_pin_and_complete_backup.sql';Fixtures=@('staff-pin-083.sql','operational-backup-083.sql')},
      @{Migration='084_database_indexes.sql';Fixtures=@('database-indexes-084.sql')})}
  )
  foreach($group in $groups){
    & $psql @argsLocal -c "CREATE DATABASE $($group.Database) TEMPLATE $($group.Template);" | Out-Null
    if($LASTEXITCODE-ne0){throw "Unable to clone $($group.Database)"}
    $cloneArgs=@('-X','-qAtw','-h','127.0.0.1','-p','55461','-U','orl_test_owner','-d',$group.Database,'-v','ON_ERROR_STOP=1')
    $recovery=& $psql @cloneArgs -c "select public.orl_ic_c1_finalize_full_dump_recovery((select generation from orl_private.c1_restore_generation where singleton),'ROTATE C1 GENERATION AND INVALIDATE SESSIONS',false)->>'status';"
    if($LASTEXITCODE-ne0 -or $recovery-ne'READY'){throw "Test clone recovery failed: $($group.Database)"}
    foreach($release in $group.Releases){
      & $psql @cloneArgs -f (Join-Path $repo ('supabase/'+$release.Migration)) | Out-Null
      if($LASTEXITCODE-ne0){throw "Local migration failed: $($release.Migration)"}
      foreach($fixture in $release.Fixtures){
        & $psql @cloneArgs -f (Join-Path $PSScriptRoot ('fixtures/'+$fixture)) | Out-Null
        if($LASTEXITCODE-ne0){throw "Local integration failed: $fixture"}
        Write-Output "PASS: $fixture"
      }
    }
  }
  Write-Output "PASS: ORL local database through 084. Data directory: $data"
}finally{
  $env:ORL_IC_TEST_DATABASE=$oldDatabase
  $env:ORL_IC_TEST_PSQL=$oldPsql
  $env:ORL_IC_TEST_PORT=$oldPort
  $env:ORL_IC_TEST_C7=$oldC7
}
