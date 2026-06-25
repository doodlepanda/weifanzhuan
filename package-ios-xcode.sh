#!/usr/bin/env bash
set -euo pipefail

IOS_ASSETS="ios/PseudoReversalLayoutiOS/PseudoReversalLayoutiOS/WebAssets"
mkdir -p "$IOS_ASSETS/assets"
cp index.html "$IOS_ASSETS/index.html"
cp assets/fiona-logo.png "$IOS_ASSETS/assets/fiona-logo.png"
echo "iOS WebAssets updated: $IOS_ASSETS"
