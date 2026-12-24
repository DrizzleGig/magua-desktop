#!/bin/bash
# Always use a new simulator. Never install into an existing author or tester simulator.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d "${TMPDIR:-/tmp}/magua-check.XXXXXXXX")
python3 prepare_device.py "$work/phone"
if [[ -n "${RUNNER_TEMP:-}" ]]; then export MAGUA_SCREENS="$RUNNER_TEMP"; fi
bash "$work/phone/verify-simulator.sh" "$@"
