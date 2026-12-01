#!/usr/bin/env bash
# Self-test for check-attribution.sh: a clean history passes, each kind of AI credit fails.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/check-attribution.sh"
repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
cd "$repo"
git init -q
git config user.name test
git config user.email test@example.test

commit() { git commit -q --allow-empty -m "$1"; }
expect() { # expect pass|fail base head
  local want=$1; shift
  if bash "$script" "$@" >/dev/null; then got=pass; else got=fail; fi
  [[ "$got" == "$want" ]] || { echo "FAIL: expected $want for: $(git log -1 --format=%B)"; exit 1; }
}

commit "feat: first"
base=$(git rev-parse HEAD)

commit "feat: clean change"
expect pass "$base" HEAD
expect pass "" HEAD

commit $'fix: thing\n\nCo-Authored-By: Claude Opus <noreply@anthropic.com>'
expect fail "$base" HEAD
expect fail "" HEAD

git reset -q --hard "$base"
commit $'docs: thing\n\nGenerated with [Claude Code](https://claude.com/claude-code)'
expect fail "$base" HEAD

git reset -q --hard "$base"
commit $'feat: thing\n\nCo-authored-by: Jane Dev <jane@example.test>'
expect pass "$base" HEAD

PR_BODY=$'Summary\n\nCo-Authored-By: GitHub Copilot' expect fail "$base" HEAD
PR_TITLE="feat: clean title" expect pass "$base" HEAD

echo "check-attribution: all cases pass"
