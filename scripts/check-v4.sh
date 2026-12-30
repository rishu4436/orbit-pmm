#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
unset ORBIT_TEST_WASM ORBIT_WORKER_VERSION ORBIT_ROUND_SECONDS
manifest=contract-v4/Cargo.toml
args=(--locked --manifest-path "$manifest" --target-dir contract/target)
cargo fmt --manifest-path "$manifest" -- --check
cargo test "${args[@]}" -- --nocapture --test-threads=1
cargo build "${args[@]}" --target wasm32v1-none --release
export ORBIT_TEST_WASM="$PWD/contract/target/wasm32v1-none/release/orbit_pmm_v4.wasm"
cargo test "${args[@]}"
npm test
npm run build
