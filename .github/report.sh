#!/usr/bin/env bash
# Runs a build step. If it fails, its error lines become a GitHub annotation, which anyone can
# read on a public repo (the full log needs a signed-in admin).
#   usage: .github/report.sh "Step name" command args...
title="$1"
shift
log="$RUNNER_TEMP/step-$RANDOM.log"
set -o pipefail
"$@" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
[ "$code" -eq 0 ] && exit 0
msg=$(grep -E "error:|Error:|ERROR|error TS|✖|failed|fatal|not ok" "$log" | grep -v "^\s*$" | tail -30)
[ -z "$msg" ] && msg=$(tail -30 "$log")
msg=${msg//'%'/'%25'}
msg=${msg//$'\r'/}
msg=${msg//$'\n'/'%0A'}
echo "::error title=$title (exit $code)::$msg"
exit "$code"
