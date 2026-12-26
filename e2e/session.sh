#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d "$PWD/.session-test-XXXXXX")
trap 'rm -rf "$work"' EXIT
node_modules/.bin/tsc -p src/tsconfig-server.json --outDir "$work" --incremental false
cp e2e/session.test.mjs "$work/"
cd "$work"
openssl req -x509 -newkey rsa:2048 -nodes -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -days 1 -keyout test.key -out test.crt 2>/dev/null
node --test session.test.mjs
