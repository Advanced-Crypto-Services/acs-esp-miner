#!/usr/bin/env bash
# Run clang-tidy on the project with the repo's .clang-tidy.
# Report: warnings.txt (gitignored). Extra arguments go to `idf.py clang-check`.
# Note: --exit-code does not fail on warnings; clang-tidy exits non-zero only on errors.
set -euo pipefail

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  sed -n '2,4p' "$0" | sed 's/^# \{0,1\}//'
  echo "Usage: ./clang_check.sh [idf.py clang-check options]"
  exit 0
fi

cd "$(dirname "$0")"
if ! command -v idf.py >/dev/null 2>&1; then
  echo "idf.py not found: run '. ~/esp/esp-idf/export.sh' (or your IDF_PATH) first" >&2
  exit 1
fi

# clang-tidy needs compile commands from the clang toolchain: with the GCC
# ones it cannot find newlib headers. Keep that configuration in its own
# build dir and sdkconfig, so the GCC build's sdkconfig is not switched.
export IDF_TOOLCHAIN=clang
BUILD_DIR=build/clang
idf.py -B "$BUILD_DIR" -DIDF_TARGET=esp32s3 -DSDKCONFIG="$BUILD_DIR/sdkconfig" reconfigure >/dev/null

# The empty --run-clang-tidy-options stops pyclang from passing its own
# -checks and -header-filter, which would override .clang-tidy.
idf.py -B "$BUILD_DIR" clang-check --run-clang-tidy-options "" --exclude-paths managed_components "$@"
