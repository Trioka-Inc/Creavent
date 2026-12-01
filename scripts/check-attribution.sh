#!/usr/bin/env bash
# Fails when commit messages, or the PR title and body, credit an AI tool. Team rule: no AI attribution anywhere.
# Usage: check-attribution.sh [base-sha] [head-sha]. With no base (or an all-zero one) only the head commit is checked.
set -euo pipefail

pattern='co-authored-by:.*(claude|anthropic|openai|chatgpt|gpt|copilot|cursor|gemini|codeium|devin)|generated (with|by) .*(claude|chatgpt|copilot|cursor|gemini|codex)|noreply@anthropic\.com'

base="${1:-}"
head="${2:-HEAD}"

if [[ -z "$base" || "$base" =~ ^0+$ ]]; then
  messages=$(git log -1 --format=%B "$head")
else
  messages=$(git log --format=%B "$base..$head")
fi

text="$messages"$'\n'"${PR_TITLE:-}"$'\n'"${PR_BODY:-}"

if hits=$(grep -inE "$pattern" <<<"$text"); then
  echo "AI attribution found. Remove these lines from the commits or the PR text:"
  echo "$hits"
  exit 1
fi

echo "No AI attribution found."
