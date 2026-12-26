#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .tls
openssl req -x509 -newkey rsa:2048 -nodes -subj /CN=auth.localhost \
  -addext subjectAltName=DNS:auth.localhost -days 2 \
  -keyout .tls/server.key -out .tls/server.crt 2>/dev/null
docker compose -p cleanslate-oidc-test up -d --build
for url in https://localhost/auth https://localhost/ https://auth.localhost:9091/.well-known/openid-configuration http://localhost:8080/healthz; do
  echo "Waiting for $url"
  curl -kfsS --retry 45 --retry-all-errors --retry-delay 2 --max-time 5 "$url" >/dev/null
done
