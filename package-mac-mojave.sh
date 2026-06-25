#!/usr/bin/env bash
set -euo pipefail

npm install
npx electron-builder --mac dmg --x64
