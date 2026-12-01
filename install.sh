#!/usr/bin/env bash
# Deprecated shim. The Node.js CLI is the installer now; this file only keeps old install links working.
set -e
if [ "${1:-}" = "--uninstall" ]; then
  exec npx --yes github:haknazar22/astack uninstall
fi
exec npx --yes github:haknazar22/astack init "$@"
