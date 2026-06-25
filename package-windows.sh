#!/usr/bin/env bash
set -euo pipefail

npm install
npx electron-builder --win portable zip
