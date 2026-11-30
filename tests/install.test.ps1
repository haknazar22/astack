param([switch]$Child)

$ErrorActionPreference = "Stop"
$Installer = Join-Path (Split-Path $PSScriptRoot -Parent) "install.ps1"

if (-not $Child) {
  $Root = Join-Path $env:TEMP ("astack-test-" + [guid]::NewGuid().ToString())
  New-Item -ItemType Directory -Path $Root | Out-Null
  $OldProfile, $OldDrive, $OldPath = $env:USERPROFILE, $env:HOMEDRIVE, $env:HOMEPATH
  try {
    $env:USERPROFILE = $Root
    $env:HOMEDRIVE = $Root.Substring(0, 2)
    $env:HOMEPATH = $Root.Substring(2)
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath -Child
    if ($LASTEXITCODE -ne 0) { throw "Installer test failed with exit code $LASTEXITCODE." }
  } finally {
    $env:USERPROFILE, $env:HOMEDRIVE, $env:HOMEPATH = $OldProfile, $OldDrive, $OldPath
    Remove-Item -LiteralPath $Root -Recurse -Force
  }
  exit 0
}

function Assert($Condition, $Message) {
  if (-not $Condition) { throw $Message }
}

function global:git {
  $global:GitCalls += ,@($args)
  if ($global:FailGit) {
    $global:LASTEXITCODE = 17
    return
  }
  $global:LASTEXITCODE = 0
  if ($args[0] -eq "clone") {
    $Target = $args[-1]
    New-Item -ItemType Directory -Force -Path "$Target\.git" | Out-Null
    $Name = Split-Path $Target -Leaf
    $Paths = switch ($Name) {
      "repo" { @("skills\start","skills\ideation","skills\build","skills\test","skills\ship") }
      "gstack" { @("office-hours","plan-ceo-review","plan-eng-review","autoplan","qa","careful","ship","gstack-ship") }
      "pocock" { @("skills\productivity\grill-me") }
      "pstack" { @("skills\poteto-mode","skills\architect","skills\how","skills\blast-radius","skills\create-verification-skill","skills\benchmark-checklist","skills\unslop") }
      "context7" { @("skills\find-docs") }
      "superpowers" { @("skills\systematic-debugging","skills\writing-plans","skills\test-driven-development","skills\subagent-driven-development") }
      "vercel-agent-skills" { @("skills\react-best-practices") }
      "impeccable" { @(".agents\skills\impeccable",".agents\skills\critique","skills\critique","critique") }
      "agent-browser" { @("skills\agent-browser") }
    }
    foreach ($Path in $Paths) {
      New-Item -ItemType Directory -Force -Path "$Target\$Path" | Out-Null
      Set-Content -LiteralPath "$Target\$Path\SKILL.md" -Value "fixture"
    }
    if ($Name -eq "repo") {
      Set-Content -LiteralPath "$Target\AGENTS.md" -Value "<!-- BEGIN ASTACK -->`nfixture`n<!-- END ASTACK -->"
    }
  } elseif ($args[0] -eq "-C" -and $args[2] -eq "status" -and
      ($global:Dirty -or $args[1] -eq $global:DirtyPath)) {
    Write-Output " M changed"
  }
}

$global:GitCalls = @()
$global:FailGit = $true
try {
  & $Installer
  throw "Expected a Git failure."
} catch {
  Assert ($_.Exception.Message -match "Git failed") "Git failure was not surfaced."
}

$global:FailGit = $false
$Existing = "$HOME\.github\skills\start"
New-Item -ItemType Directory -Force -Path $Existing | Out-Null
Set-Content -LiteralPath "$Existing\keep.txt" -Value "keep"
$Instructions = "$HOME\.github\copilot-instructions.md"
$Original = "  existing " + [char]0x4F60 + [char]0x597D + "`n`n"
[System.IO.File]::WriteAllText($Instructions, $Original)
try {
  & $Installer
  throw "Expected an unrelated skill conflict."
} catch {
  Assert ($_.Exception.Message -match "Refusing to replace non-astack path") "Unexpected conflict error: $($_.Exception.Message) $($_.ScriptStackTrace)"
}
Assert (Test-Path -LiteralPath "$Existing\keep.txt") "Unrelated skill data was removed."
Remove-Item -LiteralPath "$Existing\keep.txt"
Remove-Item -LiteralPath $Existing

& $Installer
$InstalledInstructions = [System.IO.File]::ReadAllText($Instructions)
& $Installer
Invoke-Expression (Get-Content -LiteralPath $Installer -Raw)
Assert (Test-Path -LiteralPath "$HOME\.agents\skills\start\SKILL.md") "Agent skill was not linked."
Assert (Test-Path -LiteralPath "$HOME\.github\skills\ship\SKILL.md") "Ship skill was not linked."
Assert ([System.IO.File]::ReadAllText($Instructions).StartsWith($Original)) "Existing instructions were changed."
Assert ([System.IO.File]::ReadAllText($Instructions) -eq $InstalledInstructions) "Repeated installation changed instructions."
foreach ($Path in @("/skills/find-docs","/skills/writing-plans","/skills/test-driven-development",
    "/skills/subagent-driven-development","/skills/react-best-practices")) {
  Assert ([bool]($global:GitCalls | Where-Object { $_ -contains $Path })) "Sparse checkout omitted $Path."
}
Write-Output "Install and update: passed"

$global:Dirty = $true
$global:GitCalls = @()
try {
  & $Installer
  throw "Expected a dirty repository failure."
} catch {
  Assert ($_.Exception.Message -match "Refusing to overwrite changes") "Dirty repository was not protected."
}
Assert (-not ($global:GitCalls | Where-Object { $_ -contains "reset" })) "Dirty repository was reset."
$global:Dirty = $false
$global:DirtyPath = "$HOME\.astack\src\gstack"
$global:GitCalls = @()
try {
  & $Installer
  throw "Expected a dirty upstream repository failure."
} catch {
  Assert ($_.Exception.Message -match "Refusing to overwrite changes") "Dirty upstream repository was not protected."
}
Assert (-not ($global:GitCalls | Where-Object { $_ -contains $global:DirtyPath -and ($_ -contains "reset" -or $_ -contains "sparse-checkout") })) "Dirty upstream repository was modified."
Write-Output "Git failure, unrelated directory and dirty repository: passed"

$Unowned = "$HOME\.github\skills\build"
[System.IO.Directory]::Delete($Unowned)
New-Item -ItemType Directory -Path $Unowned | Out-Null
Set-Content -LiteralPath "$Unowned\keep.txt" -Value "keep"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Installer -Uninstall
Assert ($LASTEXITCODE -eq 0) "Uninstall failed."
Assert (Test-Path -LiteralPath "$Unowned\keep.txt") "Uninstall removed an unrelated directory."
Assert (-not (Test-Path -LiteralPath "$HOME\.astack")) "Uninstall left the astack directory."
Assert ([System.IO.File]::ReadAllText($Instructions).StartsWith($Original)) "Uninstall changed existing instructions."
Write-Output "Uninstall preserves unrelated directories: passed"
