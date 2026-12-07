#!/bin/sh
# `npm run test:offline`: runs `npm test` (or the given command) inside a
# fresh network namespace with only loopback up, so the run has no route
# off the machine at all. This is on top of the offline guard, which every
# test and run already loads.
#
# 1. Unprivileged: `unshare -rn` (needs user namespaces).
# 2. Else, with passwordless sudo: `sudo unshare -n`, then back to this user.
# 3. Else: says so and exits 2. The fallback is `npm test` alone (the guard
#    still fails any non-loopback call) or running this on a machine where
#    either of the above works, e.g. a Linux VM or CI runner.
set -eu
cd "$(dirname "$0")/.."
[ "$#" -gt 0 ] || set -- npm test
CMD=$(printf '%s ' "$@")

if unshare -rn true 2>/dev/null; then
  echo "test:offline: unshare -rn (loopback only)"
  exec unshare -rn sh -c "ip link set lo up && $CMD"
fi
if command -v sudo >/dev/null && sudo -n true 2>/dev/null; then
  echo "test:offline: sudo unshare -n, running as $(id -un) (loopback only)"
  # (sudo may warn "unable to resolve host": that is the namespace working.)
  exec sudo -n unshare -n sh -c "ip link set lo up && exec sudo -n -u $(id -un) env PATH='$PATH' HOME='$HOME' $CMD"
fi
echo "test:offline: no network namespace available (unshare -rn and sudo both failed)." >&2
echo "Run 'npm test' instead: the offline guard still fails any non-loopback call." >&2
exit 2
