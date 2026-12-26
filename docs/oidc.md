# Clean Slate with Authelia

Use the oidc-auth branch. Build the client with NEXT_PUBLIC_USE_OIDC=true and optionally NEXT_PUBLIC_OIDC_BUTTON_LABEL. The static client needs these at build time. Build the server from Dockerfile.server at the same revision. Use the matching upstream GraphQL schema. For Compose, run configuration.sh and docker compose up -d --build from this branch. Avoid deploy.sh since it pulls upstream main.

## Server configuration

Set AUTH_MODE=oidc, DOMAIN to the public hostname without a scheme, OIDC_ISSUER_URL to the HTTPS issuer, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET to a confidential client, and HASURA_HOST to the internal host and port (default graphql-server:8080). Use the same HASURA_GRAPHQL_ADMIN_SECRET and HS256 JWT_SIGNING_SECRET (at least 32 random bytes) as Hasura. Keep these secrets out of the client. Disable Firebase. Never expose Hasura administration, direct database ports or the auth server to the public network.

Use a single auth replica. Route /auth/oidc/* to port 3001, /v1/graphql including WebSocket upgrades to 8080 and the UI to 3000 over one TLS origin. Keep /auth as an internal health check. Disable query and cookie logging on the reverse proxy. Restrict CORS to the UI origin.

Register https://YOUR_HOST/auth/oidc/callback with authorization code, S256 PKCE, client_secret_post and openid, profile, email scopes. In Authelia use a deny-by-default OIDC client authorization policy with two_factor for group:cleanslate. All users allowed by this policy are provisioned. The issuer and subject must remain stable. This preserves existing oidc:<sub> profiles with the default claim. Plan an explicit migration before changing providers or moving from custom claims or token accounts. Rotate the Hasura JWT secret at cutover to invalidate old long-lived tokens.

## Session behavior

An opaque Secure HttpOnly cookie references a one-hour in-memory session. The server binds each five-minute login transaction to its browser and keeps no refresh token. Restarting the server signs users out. The browser requests short-lived Hasura tokens in memory. The OIDC build skips offline profile caching. Logout ends the application session. Users sharing devices should also log out of Authelia before switching accounts. Authelia policy changes apply at the next authorization, up to one hour later. Issued GraphQL JWTs expire within five minutes and never outlive the session. Verify WebSocket expiration on your deployed Hasura version.

## Tests

See [the test guide](../e2e/README.md). Use a separate database for integration tests. Back up the database before applying upstream migrations.

## Maintaining the fork

Enable Actions in the fork. Pushes to oidc-auth and PRs targeting it run the OIDC checks. Publish only after review by tagging the tested branch tip with vX.Y.Z-oidc.N. The tag workflow reruns the checks and publishes versioned client and authentication-server images under ghcr.io/theiam79/cleanslate. Pair them with the equivalent upstream GraphQL release. Do not assume a matching release exists for an arbitrary upstream main commit.

GitHub loads scheduled workflows from the default branch. To activate the daily release check while keeping main as default, install only .github/workflows/oidc-sync.yml on main and allow Actions to create PRs. The schedule proposes stable releases without modifying oidc-auth. Merge with a merge commit. Confirm CI ran on the proposed merge before approval. If bot events do not start CI, push a reviewed update to the proposal branch. If PR creation fails after a branch was pushed, open a PR from the existing sync branch. For upstream workflow changes that the Actions token cannot push, merge the upstream release manually. Do not publish a release until migrations and identity changes are reviewed.
