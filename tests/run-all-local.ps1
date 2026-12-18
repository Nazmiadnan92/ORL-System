param([string]$PostgresBin,[switch]$ApplicationOnly)
$ErrorActionPreference='Stop'

# Database-dependent tests need the correct migration state, so run them using
# the disposable PostgreSQL runners rather than as parallel Node test files.
$previousPsql=$env:ORL_IC_TEST_PSQL
$previousPort=$env:ORL_IC_TEST_PORT
$previousPowerShell=$env:ORL_TEST_PWSH
try {
  $env:ORL_IC_TEST_PSQL=$null
  $env:ORL_IC_TEST_PORT=$null
  $env:ORL_TEST_PWSH=(Get-Process -Id $PID).Path
  $tests=Get-ChildItem (Join-Path $PSScriptRoot 'ic-write'),(Join-Path $PSScriptRoot 'ic-foundation') -Filter '*.test.mjs' |
    Where-Object { $_.Name -notlike '*-integration.test.mjs' }
  & node --test --test-concurrency=1 @($tests.FullName)
  if($LASTEXITCODE-ne0){throw 'Application, browser or release checks failed.'}
  foreach($name in @('c6-runner-errors.test.ps1','release-ca.test.ps1')){
    & (Join-Path $PSScriptRoot ('ic-write/'+$name))
    if($LASTEXITCODE-ne0){throw "PowerShell checks failed: $name"}
  }
  if(!$ApplicationOnly){
    & (Join-Path $PSScriptRoot 'ic-foundation/run-local.ps1') -IncludeC1 -PostgresBin $PostgresBin -SkipC7Replay
    if($LASTEXITCODE-ne0){throw 'Foundation database checks failed.'}
    & (Join-Path $PSScriptRoot 'ic-write/run-c7-local.ps1') -WithLatest -PostgresBin $PostgresBin
    if($LASTEXITCODE-ne0){throw 'Latest database checks failed.'}
  }
} finally {
  $env:ORL_IC_TEST_PSQL=$previousPsql
  $env:ORL_IC_TEST_PORT=$previousPort
  $env:ORL_TEST_PWSH=$previousPowerShell
}
