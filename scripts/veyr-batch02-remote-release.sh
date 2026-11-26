#!/usr/bin/env bash
set -euo pipefail

# Compatibility entrypoint retained for older notes/bookmarks.
# The release is no longer Batch02-only; it covers the complete Veyr schema delta.
exec bash "$(dirname "$0")/veyr-remote-release.sh" "$@"
