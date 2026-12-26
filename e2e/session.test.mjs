// Local contract test with a temporary HTTPS issuer and a Hasura stub.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:https'
import { createServer as http } from 'node:http'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { SignJWT, generateKeyPair, exportJWK, jwtVerify } from 'jose'

test('browser-bound OIDC sessions and profile provisioning', async (t) => {
  const issuer = 'https://127.0.0.1:18443'
  const origin = 'https://localhost'
  const base = 'http://127.0.0.1:3001/auth'
  const key = 'session-test-'.repeat(4)
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const profiles = new Set()
  let sub = 'alice',
    nonce,
    challenge,
    fail = false
  const provider = createServer(
    { key: readFileSync('test.key'), cert: readFileSync('test.crt') },
    async (req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/.well-known/openid-configuration')
        return res.end(
          JSON.stringify({
            issuer,
            authorization_endpoint: issuer + '/authorize',
            token_endpoint: issuer + '/token',
            jwks_uri: issuer + '/keys',
            id_token_signing_alg_values_supported: ['RS256'],
            response_types_supported: ['code'],
            subject_types_supported: ['public'],
          })
        )
      if (req.url === '/keys')
        return res.end(JSON.stringify({ keys: [await exportJWK(publicKey)] }))
      let body = ''
      for await (const part of req) body += part
      const params = new URLSearchParams(body)
      assert.equal(
        createHash('sha256')
          .update(params.get('code_verifier'))
          .digest('base64url'),
        challenge
      )
      const id_token = await new SignJWT({ nonce, sub })
        .setIssuer(issuer)
        .setAudience('app')
        .setIssuedAt()
        .setExpirationTime('5m')
        .setProtectedHeader({ alg: 'RS256' })
        .sign(privateKey)
      res.end(
        JSON.stringify({
          access_token: 'fixture',
          token_type: 'Bearer',
          id_token,
        })
      )
    }
  )
  const db = http(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    const authId = JSON.parse(body).variables.id
    res.setHeader('Content-Type', 'application/json')
    if (fail)
      return res.end(JSON.stringify({ errors: [{ message: 'offline' }] }))
    profiles.add(authId)
    res.end(JSON.stringify({ data: { insert_profiles_one: { authId } } }))
  })
  provider.listen(18443, '127.0.0.1')
  db.listen(18080, '127.0.0.1')
  t.after(() => {
    provider.close()
    db.close()
  })
  const child = spawn(process.execPath, ['server.js'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      NODE_EXTRA_CA_CERTS: 'test.crt',
      DOMAIN: 'localhost',
      AUTH_MODE: 'oidc',
      OIDC_ISSUER_URL: issuer,
      OIDC_CLIENT_ID: 'app',
      OIDC_CLIENT_SECRET: 'fixture',
      HASURA_HOST: '127.0.0.1:18080',
      HASURA_GRAPHQL_ADMIN_SECRET: 'fixture',
      JWT_SIGNING_SECRET: key,
    },
  })
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill()
      await once(child, 'exit')
    }
  })
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base)).ok) break
    } catch {}
    await sleep(100)
  }
  const post = (path, cookie = '') =>
    fetch(base + path, { method: 'POST', headers: { origin, cookie } })
  for (const path of ['/login', '/graphql'])
    assert.equal((await post(path)).status, 404)
  assert.equal((await post('/oidc/session')).status, 401)
  async function login() {
    const r = await fetch(base + '/oidc/login', { redirect: 'manual' })
    assert.equal(r.status, 302)
    const url = new URL(r.headers.get('location'))
    const cookie = r.headers.get('set-cookie').split(';')[0]
    nonce = url.searchParams.get('nonce')
    challenge = url.searchParams.get('code_challenge')
    const callback =
      base + '/oidc/callback?code=test&state=' + url.searchParams.get('state')
    assert.equal((await fetch(callback)).status, 400)
    const finish = () =>
      fetch(callback, { headers: { cookie }, redirect: 'manual' })
    const response = await finish()
    assert.equal((await finish()).status, 400)
    if (fail) {
      assert.equal(response.status, 500)
      return
    }
    assert.equal(response.status, 303)
    assert.equal(response.headers.get('location'), '/')
    const session = response.headers
      .getSetCookie()
      .find((x) => x.startsWith('__Host-clean-session='))
    assert.match(session, /HttpOnly; Secure; SameSite=Lax/)
    const sid = session.split(';')[0]
    const { jwt } = await (await post('/oidc/session', sid)).json()
    const { payload } = await jwtVerify(jwt, new TextEncoder().encode(key), {
      audience: 'urn:localhost',
    })
    assert.ok(payload.exp <= Date.now() / 1000 + 300)
    assert.equal(
      payload['https://hasura.io/jwt/claims']['x-hasura-user-id'],
      'oidc:' + sub
    )
    return sid
  }
  const alice = await login()
  await login()
  assert.equal(profiles.size, 1)
  sub = 'bob'
  const bob = await login()
  assert.equal(profiles.size, 2)
  assert.equal((await post('/oidc/logout', alice)).status, 204)
  assert.equal((await post('/oidc/session', alice)).status, 401)
  assert.equal((await post('/oidc/session', bob)).status, 200)
  fail = true
  await login()
})
