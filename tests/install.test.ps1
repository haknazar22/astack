$ErrorActionPreference = "Stop"
$Installer = Join-Path (Split-Path $PSScriptRoot -Parent) "install.ps1"
$Root = Join-Path $env:TEMP ("astack-install-test-" + [guid]::NewGuid().ToString())
$Bin = Join-Path $Root "bin"
$Log = Join-Path $Root "npx-args.txt"
$OldPath, $OldLog, $OldExit = $env:PATH, $env:ASTACK_NPX_LOG, $env:ASTACK_NPX_EXIT

function Assert($Condition, $Message) {
  if (-not $Condition) { throw $Message }
}

function Invoke-Installer([switch]$Uninstall) {
  $CommandArgs = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $Installer)
  if ($Uninstall) { $CommandArgs += "-Uninstall" }
  & powershell.exe @CommandArgs
  return $LASTEXITCODE
}

try {
  New-Item -ItemType Directory -Path $Bin -Force | Out-Null
  @'
@echo off
echo %*>"%ASTACK_NPX_LOG%"
exit /b %ASTACK_NPX_EXIT%
'@ | Set-Content -LiteralPath (Join-Path $Bin "npx.cmd") -Encoding ASCII
  $env:PATH = "$Bin;$OldPath"
  $env:ASTACK_NPX_LOG = $Log
  $env:ASTACK_NPX_EXIT = "0"

  Assert ((Invoke-Installer) -eq 0) "Install shim did not return npx's success code."
  Assert ([System.IO.File]::ReadAllText($Log).Trim() -eq "--yes github:haknazar22/astack init") "Install shim invoked the wrong command."

  Assert ((Invoke-Installer -Uninstall) -eq 0) "Uninstall shim did not return npx's success code."
  Assert ([System.IO.File]::ReadAllText($Log).Trim() -eq "--yes github:haknazar22/astack uninstall") "Uninstall shim invoked the wrong command."

  $env:ASTACK_NPX_EXIT = "17"
  Assert ((Invoke-Installer) -eq 17) "Install shim did not propagate npx's failure code."
  Write-Output "Installer shim: passed"
} finally {
  $env:PATH = $OldPath
  if ($null -eq $OldLog) { Remove-Item Env:ASTACK_NPX_LOG -ErrorAction SilentlyContinue }
  else { $env:ASTACK_NPX_LOG = $OldLog }
  if ($null -eq $OldExit) { Remove-Item Env:ASTACK_NPX_EXIT -ErrorAction SilentlyContinue }
  else { $env:ASTACK_NPX_EXIT = $OldExit }
  if (Test-Path -LiteralPath $Root) { Remove-Item -LiteralPath $Root -Recurse -Force }
}
