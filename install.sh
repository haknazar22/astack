#!/usr/bin/env bash
set -e
HOME_DIR="$HOME/.astack"
SKILLS="$HOME/.agents/skills"
GLOBAL_AGENTS="$HOME/.codex/AGENTS.md"
REPO="https://github.com/haknazar22/astack.git"

if [ "${1:-}" = "--uninstall" ]; then
  for s in start ideation build test ship office-hours autoplan qa careful poteto-mode architect deslop create-verification-skill grill-me grill-with-docs wayfinder frontend-design polish critique; do
    [ -L "$SKILLS/$s" ] && rm -f "$SKILLS/$s"
  done
  if [ -f "$GLOBAL_AGENTS" ]; then
    awk '/<!-- BEGIN ASTACK -->/{flag=1;next}/<!-- END ASTACK -->/{flag=0;next}!flag' "$GLOBAL_AGENTS" > "$GLOBAL_AGENTS.tmp" && mv "$GLOBAL_AGENTS.tmp" "$GLOBAL_AGENTS"
  fi
  rm -rf "$HOME_DIR"
  echo "🧹 Uninstalled astack cleanly."
  exit 0
fi

mkdir -p "$HOME_DIR/src" "$SKILLS" "$HOME/.codex"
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
sync gstack https://github.com/garrytan/gstack.git /office-hours /autoplan /qa /careful /ship /gstack-ship
sync pstack https://github.com/backnotprop/pstack.git /skills/poteto-mode /skills/architect /skills/deslop /skills/create-verification-skill
sync pocock https://github.com/mattpocock/skills.git /grill-me /grill-with-docs /wayfinder /skills/grill-me /skills/grill-with-docs /skills/wayfinder
sync impeccable https://github.com/pbakaus/impeccable.git /skills/frontend-design /skills/polish /skills/critique /frontend-design /polish /critique

link() { [ -d "$1" ] && ln -sfn "$1" "$SKILLS/$2"; }
# Link Pocock first, then gstack second so gstack always wins on any collision
for s in grill-me grill-with-docs wayfinder; do link "$HOME_DIR/src/pocock/$s" "$s"; link "$HOME_DIR/src/pocock/skills/$s" "$s"; done
for s in office-hours autoplan qa careful ship; do link "$HOME_DIR/src/gstack/$s" "$s"; done
[ ! -e "$SKILLS/ship" ] && link "$HOME_DIR/src/gstack/gstack-ship" "ship"
for s in poteto-mode architect deslop create-verification-skill; do link "$HOME_DIR/src/pstack/skills/$s" "$s"; done
for s in frontend-design polish critique; do link "$HOME_DIR/src/impeccable/$s" "$s"; link "$HOME_DIR/src/impeccable/skills/$s" "$s"; done
for w in "$HOME_DIR/repo/skills/"*; do link "$w" "$(basename "$w")"; done

touch "$GLOBAL_AGENTS"
awk '/<!-- BEGIN ASTACK -->/{flag=1;next}/<!-- END ASTACK -->/{flag=0;next}!flag' "$GLOBAL_AGENTS" > "$GLOBAL_AGENTS.tmp"
printf "\n" >> "$GLOBAL_AGENTS.tmp"
cat "$HOME_DIR/repo/AGENTS.md" >> "$GLOBAL_AGENTS.tmp"
mv "$GLOBAL_AGENTS.tmp" "$GLOBAL_AGENTS"

echo "🩺 Doctor check:"
for req in start ideation build test ship office-hours autoplan grill-me grill-with-docs wayfinder poteto-mode architect deslop frontend-design polish critique qa; do
  [ -f "$SKILLS/$req/SKILL.md" ] && echo "  ✅ $req" || echo "  ⚠️  $req missing"
done
echo "🚀 Ready! Run \$start in Codex."
