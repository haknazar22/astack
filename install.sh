#!/usr/bin/env bash
set -e
HOME_DIR="$HOME/.astack"
VSCODE_SKILLS="$HOME/.github/skills"
AGENT_SKILLS="$HOME/.agents/skills"
VSCODE_INSTRUCTIONS="$HOME/.github/copilot-instructions.md"
CODEX_AGENTS="$HOME/.codex/AGENTS.md"
REPO="https://github.com/haknazar22/astack.git"

ALL_SKILLS="start ideation build test ship office-hours autoplan plan-design-review benchmark qa careful poteto-mode architect deslop create-verification-skill grill-me grill-with-docs wayfinder frontend-design polish critique agent-browser"

if [ "${1:-}" = "--uninstall" ]; then
  for s in $ALL_SKILLS; do
    [ -L "$VSCODE_SKILLS/$s" ] && rm -f "$VSCODE_SKILLS/$s"
    [ -L "$AGENT_SKILLS/$s" ] && rm -f "$AGENT_SKILLS/$s"
  done
  for f in "$VSCODE_INSTRUCTIONS" "$CODEX_AGENTS"; do
    if [ -f "$f" ]; then
      awk '/<!-- BEGIN ASTACK -->/{flag=1;next}/<!-- END ASTACK -->/{flag=0;next}!flag' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
    fi
  done
  rm -rf "$HOME_DIR"
  echo "🧹 Uninstalled astack cleanly."
  exit 0
fi

mkdir -p "$HOME_DIR/src" "$VSCODE_SKILLS" "$AGENT_SKILLS" "$HOME/.github" "$HOME/.codex"
if [ -d "$HOME_DIR/repo/.git" ]; then
  git -C "$HOME_DIR/repo" fetch --depth 1 origin && git -C "$HOME_DIR/repo" reset --hard FETCH_HEAD >/dev/null
else
  git clone --depth 1 "$REPO" "$HOME_DIR/repo"
fi

sync() {
  local name="$1" url="$2"; shift 2; local dir="$HOME_DIR/src/$name"
  [ -d "$dir/.git" ] || git clone --depth 1 --filter=blob:none --sparse "$url" "$dir" >/dev/null
  git -C "$dir" sparse-checkout set --no-cone "$@" >/dev/null
  git -C "$dir" fetch --depth 1 origin >/dev/null && git -C "$dir" reset --hard FETCH_HEAD >/dev/null
}

echo "⚡ Pulling ONLY cherry-picked MVP skills (gstack prioritized)..."
sync gstack https://github.com/garrytan/gstack.git /office-hours /autoplan /plan-design-review /benchmark /qa /careful /ship /gstack-ship
sync pstack https://github.com/backnotprop/pstack.git /skills/poteto-mode /skills/architect /skills/deslop /skills/create-verification-skill
sync context7 https://github.com/upstash/context7.git /skills/find-docs
sync superpowers https://github.com/obra/superpowers.git /skills/systematic-debugging /skills/writing-plans /skills/test-driven-development /skills/subagent-driven-development
sync vercel-agent-skills https://github.com/vercel-labs/agent-skills.git /skills/react-best-practices
sync pocock https://github.com/mattpocock/skills.git /grill-me /grill-with-docs /wayfinder /skills/grill-me /skills/grill-with-docs /skills/wayfinder
sync impeccable https://github.com/pbakaus/impeccable.git /skills/frontend-design /skills/polish /skills/critique /frontend-design /polish /critique
sync agent-browser https://github.com/vercel-labs/agent-browser.git /skills/agent-browser /agent-browser

link() {
  if [ -d "$1" ]; then
    ln -sfn "$1" "$VSCODE_SKILLS/$2"
    ln -sfn "$1" "$AGENT_SKILLS/$2"
  fi
}
for s in grill-me grill-with-docs wayfinder; do link "$HOME_DIR/src/pocock/$s" "$s"; link "$HOME_DIR/src/pocock/skills/$s" "$s"; done
for s in office-hours autoplan plan-design-review benchmark qa careful ship; do link "$HOME_DIR/src/gstack/$s" "$s"; done
[ ! -e "$VSCODE_SKILLS/ship" ] && link "$HOME_DIR/src/gstack/gstack-ship" "ship"
for s in poteto-mode architect deslop create-verification-skill; do link "$HOME_DIR/src/pstack/skills/$s" "$s"; done
for s in frontend-design polish critique; do link "$HOME_DIR/src/impeccable/$s" "$s"; link "$HOME_DIR/src/impeccable/skills/$s" "$s"; done
link "$HOME_DIR/src/agent-browser/agent-browser" agent-browser; link "$HOME_DIR/src/agent-browser/skills/agent-browser" agent-browser
for w in "$HOME_DIR/repo/skills/"*; do link "$w" "$(basename "$w")"; done

inject_block() {
  local target="$1"
  touch "$target"
  awk '/<!-- BEGIN ASTACK -->/{flag=1;next}/<!-- END ASTACK -->/{flag=0;next}!flag' "$target" > "$target.tmp"
  printf "\n" >> "$target.tmp"
  cat "$HOME_DIR/repo/AGENTS.md" >> "$target.tmp"
  mv "$target.tmp" "$target"
}

inject_block "$VSCODE_INSTRUCTIONS"
inject_block "$CODEX_AGENTS"

echo "🩺 Doctor check:"
for req in $ALL_SKILLS; do
  [ -f "$VSCODE_SKILLS/$req/SKILL.md" ] && echo "  ✅ $req" || echo "  ⚠️  $req missing"
done
echo "🚀 Ready! In VS Code Chat (Agent mode), type /start (or \$start in Codex)."
