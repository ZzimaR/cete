#!/usr/bin/env bash
# Exercise the built plugin against the host's own dependencies in a disposable profile.
set -euo pipefail
root="$(mktemp -d)"
export DSH_HOME="$root/home"
cleanup() {
  if [[ -n "${pid:-}" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  rm -rf "$root"
}
trap cleanup EXIT
npm install --prefix "$root" --no-audit --no-fund @deepseek-ai/dsh@0.3.0-rc.2
dsh="$root/node_modules/.bin/dsh"
"$dsh" web --help >/dev/null
profile="$DSH_HOME/profiles/web"
mkdir -p "$profile/node_modules" "$root/cete/evals"
cp -R src test lib docs package.json icon.svg cordis.patch.yml locale "$root/cete/"
cp evals/*.mjs "$root/cete/evals/"
cp -R evals/roles evals/long "$root/cete/evals/"
mkdir -p "$root/cete/node_modules"
ln -s "$PWD/node_modules/react" "$root/cete/node_modules/react"
ln -s "$PWD/node_modules/temml" "$root/cete/node_modules/temml"
ln -s "$root/cete" "$profile/node_modules/dsh-cete"
node - "$profile/package.json" <<'JS'
const file = process.argv[2]
const profile = require(file)
profile.dsh.profile.bundles.push('dsh-cete')
profile.dependencies['dsh-cete'] = require('./package.json').version
require('node:fs').writeFileSync(file, JSON.stringify(profile))
JS
(cd "$root/cete" && node --experimental-strip-types --test test/*.test.mjs test/*.test.ts)
(cd "$root" && exec "$dsh" web --port 0 --no-open) >"$root/web.log" 2>&1 &
pid=$!
for attempt in {1..60}; do
  if grep -q '^dsh web: ' "$root/web.log"; then
    export CETE_WEB_URL
    CETE_WEB_URL="$(awk '/^dsh web: /{print $3; exit}' "$root/web.log")"
    node test/browser/welcome.mjs
    node test/browser/room-work.mjs
    node test/browser/workbench.mjs
    node test/browser/wizard.mjs
    node test/browser/attention.mjs
    node test/browser/together.mjs
    exit 0
  fi
  kill -0 "$pid" || break
  sleep 1
done
echo "DSH Web did not start" >&2
exit 1
