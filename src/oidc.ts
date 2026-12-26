import axios from 'axios'
import { type Request, Router } from 'express'
import * as jose from 'jose'
import * as oidc from 'openid-client'

const cookieOptions = {
  secure: true,
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
} as const
const flowCookie = '__Host-clean-flow'
const sessionCookie = '__Host-clean-session'
const minute = 60_000
const flowLifetime = 5 * minute
const sessionLifetime = 60 * minute

function cookie(req: Request, name: string) {
  return (
    req.headers.cookie
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(name + '='))
      ?.slice(name.length + 1) ?? ''
  )
}

function required(name: string) {
  const value = process.env[name]
  if (!value) throw Error('Missing ' + name)
  return value
}

async function provision(url: string, authId: string) {
  const { data } = await axios.post(
    url,
    {
      query: `mutation Provision($id: String!) {
      insert_profiles_one(object: {authId: $id, timezone: "UTC"},
        on_conflict: {constraint: profiles_authId_key, update_columns: [authId]}) {
        authId
      }
    }`,
      variables: { id: authId },
    },
    {
      headers: {
        'X-Hasura-Admin-Secret': required('HASURA_GRAPHQL_ADMIN_SECRET'),
      },
      timeout: 10000,
    }
  )
  if (data.errors?.length || data.data?.insert_profiles_one?.authId !== authId)
    throw Error('Profile provisioning failed')
}

export function oidcRouter(graphqlUrl: string) {
  const domain = required('DOMAIN')
  const origin = 'https://' + domain
  const redirect = origin + '/auth/oidc/callback'
  const issuer = new URL(required('OIDC_ISSUER_URL'))
  const id = required('OIDC_CLIENT_ID')
  const secret = required('OIDC_CLIENT_SECRET')
  const key = new TextEncoder().encode(required('JWT_SIGNING_SECRET'))
  if (
    issuer.protocol !== 'https:' ||
    new URL(origin).origin !== origin ||
    key.length < 32
  )
    throw Error('Invalid OIDC configuration')
  let config: oidc.Configuration | undefined
  async function client() {
    config ??= await oidc.discovery(
      issuer,
      id,
      secret,
      oidc.ClientSecretPost(secret)
    )
    return config
  }

  const flows = new Map<
    string,
    { state: string; nonce: string; verifier: string; until: number }
  >()
  const sessions = new Map<string, { authId: string; until: number }>()
  setInterval(() => {
    for (const [k, v] of flows) if (v.until <= Date.now()) flows.delete(k)
    for (const [k, v] of sessions) if (v.until <= Date.now()) sessions.delete(k)
  }, minute).unref()

  const router = Router()
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  router.get('/login', async (req, res) => {
    if (req.get('Sec-Fetch-Site') === 'cross-site') return res.sendStatus(403)
    if (flows.size >= 1000) return res.sendStatus(503)
    const verifier = oidc.randomPKCECodeVerifier()
    const nonce = oidc.randomNonce()
    const state = oidc.randomState()
    const flow = oidc.randomState()
    const url = oidc.buildAuthorizationUrl(await client(), {
      redirect_uri: redirect,
      response_type: 'code',
      scope: 'openid profile email',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      nonce,
      state,
    })
    flows.set(flow, {
      state,
      nonce,
      verifier,
      until: Date.now() + flowLifetime,
    })
    res.cookie(flowCookie, flow, { ...cookieOptions, maxAge: flowLifetime })
    return res.redirect(url.href)
  })
  router.get('/callback', async (req, res) => {
    const handle = cookie(req, flowCookie)
    const flow = flows.get(handle)
    flows.delete(handle)
    res.clearCookie(flowCookie, cookieOptions)
    if (!flow || flow.until <= Date.now()) return res.sendStatus(400)
    const url = new URL(redirect)
    url.search = new URL(req.originalUrl, origin).search
    const tokens = await oidc.authorizationCodeGrant(await client(), url, {
      expectedState: flow.state,
      expectedNonce: flow.nonce,
      pkceCodeVerifier: flow.verifier,
      idTokenExpected: true,
    })
    const sub = tokens.claims()?.sub
    if (!sub) return res.sendStatus(403)
    const authId = 'oidc:' + sub
    await provision(graphqlUrl, authId)
    sessions.delete(cookie(req, sessionCookie))
    const sid = oidc.randomState()
    if (sessions.size >= 10000) return res.sendStatus(503)
    sessions.set(sid, { authId, until: Date.now() + sessionLifetime })
    res.cookie(sessionCookie, sid, {
      ...cookieOptions,
      maxAge: sessionLifetime,
    })
    return res.redirect(303, '/')
  })
  router.post('/session', async (req, res) => {
    if (req.get('origin') !== origin) return res.sendStatus(403)
    const session = sessions.get(cookie(req, sessionCookie))
    if (!session || session.until <= Date.now()) return res.sendStatus(401)
    const { authId, until } = session
    const exp = Math.floor(Math.min(until, Date.now() + 5 * minute) / 1000)
    const jwt = await new jose.SignJWT({
      'https://hasura.io/jwt/claims': {
        'x-hasura-allowed-roles': ['user'],
        'x-hasura-default-role': 'user',
        'x-hasura-role': 'user',
        'x-hasura-user-id': authId,
        'x-hasura-username': authId,
      },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setAudience('urn:' + domain)
      .setExpirationTime(exp)
      .sign(key)
    return res.json({ jwt, authId, expires: exp * 1000, until })
  })
  router.post('/logout', (req, res) => {
    if (req.get('origin') !== origin) return res.sendStatus(403)
    sessions.delete(cookie(req, sessionCookie))
    flows.delete(cookie(req, flowCookie))
    res.clearCookie(flowCookie, cookieOptions)
    res.clearCookie(sessionCookie, cookieOptions)
    return res.sendStatus(204)
  })
  return router
}
