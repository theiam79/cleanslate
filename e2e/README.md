# OIDC integration tests

Run `bash e2e/session.sh` after installing dependencies with pnpm. The test compiles the production server and uses an ephemeral TLS issuer and a stub GraphQL service on loopback. It needs Node 24, OpenSSL, and free ports 3001, 18080 and 18443.

For a browser test against real services use Docker Compose, Chromium and free loopback ports 443, 5433, 8080 and 9091. Resolve auth.localhost to 127.0.0.1 on the browser host. Run from the repo root.

```sh
pnpm exec playwright install chromium
bash e2e/setup.sh
pnpm exec playwright test -c playwright.oidc.config.ts
bash e2e/teardown.sh
```

The isolated Compose project builds all three images and initializes a disposable database. The Authelia keys and passwords are public fixtures for local tests only. Teardown removes the project's test volumes.
