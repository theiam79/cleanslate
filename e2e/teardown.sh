#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
docker compose -p cleanslate-oidc-test down -v --remove-orphans
rm -f .tls/server.crt .tls/server.key
