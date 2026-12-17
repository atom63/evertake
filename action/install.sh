#!/usr/bin/env bash
# Installs a checkout's dependencies, then runs the build command. Usage: install.sh <install|auto|none> [build]
set -euo pipefail
install="${1:-auto}"
build="${2:-}"
# The lockfile may sit above the working directory (a monorepo); install from where it is.
find_up() {
  local dir="$PWD"
  while [[ "$dir" != "/" ]]; do
    for file in "$@"; do [[ -f "$dir/$file" ]] && { echo "$dir/$file"; return; }; done
    dir="$(dirname "$dir")"
  done
}
if [[ "$install" == "auto" ]]; then
  lock="$(find_up pnpm-lock.yaml yarn.lock bun.lock bun.lockb package-lock.json)"
  case "$(basename "${lock:-none}")" in
    pnpm-lock.yaml) corepack enable >/dev/null 2>&1 || npm i -g pnpm >/dev/null
                    (cd "$(dirname "$lock")" && pnpm install --frozen-lockfile) ;;
    yarn.lock)      corepack enable >/dev/null 2>&1 || true
                    (cd "$(dirname "$lock")" && yarn install --immutable 2>/dev/null || yarn install --frozen-lockfile) ;;
    bun.lock|bun.lockb)
      command -v bun >/dev/null || { echo "::error::bun is not installed; add oven-sh/setup-bun before this step"; exit 1; }
      (cd "$(dirname "$lock")" && bun install --frozen-lockfile) ;;
    package-lock.json)  (cd "$(dirname "$lock")" && npm ci) ;;
    *) npm install ;;
  esac
elif [[ "$install" != "none" ]]; then
  bash -c "$install"
fi
if [[ -n "$build" ]]; then bash -c "$build"; fi
