# Deprecated shim. The Node.js CLI is the installer now; this file only keeps old install links working.
param([switch]$Uninstall)

$Command = if ($Uninstall) { "uninstall" } else { "init" }
& npx --yes github:haknazar22/astack $Command
exit $LASTEXITCODE
