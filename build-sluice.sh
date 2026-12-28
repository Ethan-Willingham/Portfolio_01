#!/usr/bin/env bash
# Rebuild js/sluice.js from its fragments in js/sluice/.
#
# Edit js/sluice/NNN-*.js and bump GAME_VERSION, then run ./build-sluice.sh.
# The builder concatenates the fragments in numeric order and stamps both
# entry pages. Only the assembled bundle is a complete JavaScript program.
set -euo pipefail
exec node "$(dirname "$0")/tools/build-sluice.mjs"
