#!/usr/bin/env bash
# Runs the Swift tests that need neither the app nor a simulator. Only works on a Mac.
source "$(dirname "$0")/common.sh"
vault=modules/private-vault
xcrun swiftc -o build/vault-tests "$vault/ios/VaultFormat.swift" "$vault/ios/VaultStore.swift" \
  "$vault/swift-tests/main.swift"
build/vault-tests "$vault/fixtures/sample.ssovault"
