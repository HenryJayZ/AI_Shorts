#!/usr/bin/env bash
# Source this file: source ./env.sh
export PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PATH="$PROJECT_ROOT/.toolchain/node/bin:$PROJECT_ROOT/.toolchain/ffmpeg:$PATH"
export PLAYWRIGHT_BROWSERS_PATH="$PROJECT_ROOT/.cache/ms-playwright"
export PYTHONPATH="$PROJECT_ROOT/.pydeps${PYTHONPATH:+:$PYTHONPATH}"
export NODE_PATH="$PROJECT_ROOT/node_modules"
