param([switch]$Uninstall)

$ErrorActionPreference = "Stop"
$HomeDir = "$HOME\.astack"
$VsCodeSkills = "$HOME\.github\skills"
$AgentSkills = "$HOME\.agents\skills"
$VsCodeInst = "$HOME\.github\copilot-instructions.md"
$CodexAgents = "$HOME\.codex\AGENTS.md"
$Repo = "https://github.com/haknazar22/astack.git"
$AllSkills = @("start","ideation","build","test","ship","office-hours","autoplan","plan-design-review","benchmark","qa","careful","poteto-mode","architect","deslop","create-verification-skill","grill-me","grill-with-docs","wayfinder","frontend-design","polish","critique","agent-browser")

function Invoke-Git {
  & git @args
  if ($LASTEXITCODE -ne 0) { throw "Git failed with exit code $LASTEXITCODE." }
}

function Remove-AstackLink($Path, [switch]$SkipUnowned) {
  if (-not (Test-Path -LiteralPath $Path)) { return }
  $Item = Get-Item -LiteralPath $Path -Force
  $Prefix = [System.IO.Path]::GetFullPath($HomeDir).TrimEnd('\') + '\'
  if (-not ($Item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -or
      -not $Item.Target -or
      -not [System.IO.Path]::GetFullPath(@($Item.Target)[0]).StartsWith($Prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
    if ($SkipUnowned) {
      Write-Warning "Leaving non-astack path unchanged: $Path"
      return
    }
    throw "Refusing to replace non-astack path: $Path"
  }
  [System.IO.Directory]::Delete($Path)
}

if ($Uninstall) {
  foreach ($s in $AllSkills) {
    foreach ($dir in @($VsCodeSkills, $AgentSkills)) {
      Remove-AstackLink (Join-Path $dir $s) -SkipUnowned
    }
  }
  foreach ($f in @($VsCodeInst, $CodexAgents)) {
    if (Test-Path -LiteralPath $f) {
      $txt = [System.IO.File]::ReadAllText($f)
      $txt = [regex]::Replace($txt, "(?s)<!-- BEGIN ASTACK -->.*?<!-- END ASTACK -->\r?\n?", "")
      [System.IO.File]::WriteAllText($f, $txt)
    }
  }
  if (Test-Path -LiteralPath $HomeDir) { Remove-Item -LiteralPath $HomeDir -Recurse -Force }
  Write-Host "Uninstalled astack."
  exit 0
}

function Update-Repository($Path) {
  if (Invoke-Git -C $Path status --porcelain) {
    throw "Refusing to overwrite changes in $Path."
  }
  Invoke-Git -C $Path fetch --depth 1 origin | Out-Null
  Invoke-Git -C $Path reset --hard FETCH_HEAD | Out-Null
}

New-Item -ItemType Directory -Force -Path "$HomeDir\src", $VsCodeSkills, $AgentSkills, "$HOME\.github", "$HOME\.codex" | Out-Null
if (Test-Path "$HomeDir\repo\.git") {
  Update-Repository "$HomeDir\repo"
} else {
  Invoke-Git clone --depth 1 $Repo "$HomeDir\repo" | Out-Null
}

function Sync-Sparse($Name, $Url, [string[]]$Paths) {
  $Target = "$HomeDir\src\$Name"
  if (-not (Test-Path "$Target\.git")) {
    Invoke-Git clone --depth 1 --filter=blob:none --sparse $Url $Target | Out-Null
  }
  Update-Repository $Target
  Invoke-Git -C $Target sparse-checkout set --no-cone @Paths | Out-Null
}

Write-Host "Pulling selected upstream skills (gstack prioritized)..."
Sync-Sparse "gstack" "https://github.com/garrytan/gstack.git" @("/office-hours","/autoplan","/plan-design-review","/benchmark","/qa","/careful","/ship","/gstack-ship")
Sync-Sparse "pstack" "https://github.com/backnotprop/pstack.git" @("/skills/poteto-mode","/skills/architect","/skills/deslop","/skills/create-verification-skill")
Sync-Sparse "pocock" "https://github.com/mattpocock/skills.git" @("/grill-me","/grill-with-docs","/wayfinder","/skills/grill-me","/skills/grill-with-docs","/skills/wayfinder")
Sync-Sparse "impeccable" "https://github.com/pbakaus/impeccable.git" @("/skills/frontend-design","/skills/polish","/skills/critique","/frontend-design","/polish","/critique")
Sync-Sparse "agent-browser" "https://github.com/vercel-labs/agent-browser.git" @("/skills/agent-browser","/agent-browser")

function Link-Skill($Src, $Name) {
  if (Test-Path -LiteralPath $Src) {
    foreach ($DestRoot in @($VsCodeSkills, $AgentSkills)) {
      $Dest = Join-Path $DestRoot $Name
      Remove-AstackLink $Dest
      New-Item -ItemType Junction -Path $Dest -Target $Src | Out-Null
    }
  }
}

foreach ($s in @("grill-me","grill-with-docs","wayfinder")) { Link-Skill "$HomeDir\src\pocock\$s" $s; Link-Skill "$HomeDir\src\pocock\skills\$s" $s }
foreach ($s in @("office-hours","autoplan","plan-design-review","benchmark","qa","careful","ship")) { Link-Skill "$HomeDir\src\gstack\$s" $s }
if (-not (Test-Path "$VsCodeSkills\ship")) { Link-Skill "$HomeDir\src\gstack\gstack-ship" "ship" }
foreach ($s in @("poteto-mode","architect","deslop","create-verification-skill")) { Link-Skill "$HomeDir\src\pstack\skills\$s" $s }
foreach ($s in @("frontend-design","polish","critique")) { Link-Skill "$HomeDir\src\impeccable\$s" $s; Link-Skill "$HomeDir\src\impeccable\skills\$s" $s }
Link-Skill "$HomeDir\src\agent-browser\agent-browser" "agent-browser"; Link-Skill "$HomeDir\src\agent-browser\skills\agent-browser" "agent-browser"
Get-ChildItem "$HomeDir\repo\skills" -Directory | ForEach-Object { Link-Skill $_.FullName $_.Name }

$Block = [System.IO.File]::ReadAllText("$HomeDir\repo\AGENTS.md").Trim()
foreach ($f in @($VsCodeInst, $CodexAgents)) {
  if (-not (Test-Path $f)) { New-Item -ItemType File -Path $f -Force | Out-Null }
  $Cur = [System.IO.File]::ReadAllText($f)
  $Pattern = "(?s)<!-- BEGIN ASTACK -->.*?<!-- END ASTACK -->"
  if ([regex]::IsMatch($Cur, $Pattern)) {
    $Cur = [regex]::Replace($Cur, $Pattern, [System.Text.RegularExpressions.MatchEvaluator]{ param($Match) $Block })
  } else {
    if ($Cur.Length -gt 0 -and -not $Cur.EndsWith("`n")) { $Cur += "`n" }
    $Cur += "`n" + $Block + "`n"
  }
  [System.IO.File]::WriteAllText($f, $Cur)
}

Write-Host "Doctor check:"
$Missing = @()
foreach ($req in $AllSkills) {
  if (Test-Path "$VsCodeSkills\$req\SKILL.md") {
    Write-Host "  OK $req"
  } else {
    Write-Warning "$req missing"
    $Missing += $req
  }
}
if ($Missing.Count -gt 0) { throw "Missing skills: $($Missing -join ', ')" }
Write-Host "Ready! In VS Code Chat (Agent mode), type /start (or `$start in Codex)."
