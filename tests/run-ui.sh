#!/usr/bin/env bash
# Testele de interfață (Chromium): reface renderer/bundle.js din src/, apoi rulează tests/ui.test.cjs.
# Pe un calculator fără Playwright: npm i playwright-core, sau NODE_PATH=/opt/npm-tools/node_modules (cum e în containerul de lucru).
set -e
cd "$(dirname "$0")/.."
[ -d /opt/npm-tools/node_modules ] && export NODE_PATH="${NODE_PATH:-/opt/npm-tools/node_modules}"
env -u NO_PROXY -u no_proxy npm_config_noproxy=localhost node scripts/build.mjs >/dev/null
exec node tests/ui.test.cjs "$@"
