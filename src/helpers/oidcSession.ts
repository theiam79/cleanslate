import { loginKey, profileKey, tokenKey } from './constants'

type Session = { jwt: string; authId: string; expires: number; until: number }
let active: Session | undefined
let pending: Promise<Session | undefined> | undefined
let ended = false
const changeKey = 'cleanslate-oidc-change'
const announce = () => localStorage.setItem(changeKey, crypto.randomUUID())

export const signedIn = () => !!active && active.until > Date.now()

export async function endSession() {
  ended = true
  active = undefined
  const response = await fetch('/auth/oidc/logout', {
    method: 'POST',
    keepalive: true,
  })
  if (response.ok) {
    localStorage.removeItem('oidc-user')
    announce()
  }
  return response
}

async function refresh() {
  const response = await fetch('/auth/oidc/session', {
    method: 'POST',
    cache: 'no-store',
  })
  if (response.status === 401) return undefined
  if (!response.ok) throw Error('Unable to load session')
  return (await response.json()) as Session
}

export async function sessionToken() {
  if (ended) throw Error('Signed out')
  if (active && active.expires > Date.now() + 30000) return active.jwt
  const previous = active
  try {
    pending ??= refresh().finally(() => {
      pending = undefined
    })
    const next = await pending
    if (ended) throw Error('Signed out')
    if (previous && previous.authId !== next?.authId) {
      location.reload()
      throw Error('Session changed')
    }
    active = next
    return active?.jwt ?? ''
  } catch (e) {
    if (!ended && previous) location.reload()
    throw e
  }
}

export function watchSession(onReady: (authenticated: boolean) => void) {
  let disposed = false
  for (const key of [profileKey, tokenKey, loginKey, 'JWT'])
    localStorage.removeItem(key)
  const changed = (e: StorageEvent) => {
    if (e.key === changeKey) location.reload()
  }
  const resume = (e: PageTransitionEvent) => {
    if (e.persisted) location.reload()
  }
  window.addEventListener('storage', changed)
  window.addEventListener('pageshow', resume)
  let timer: number | undefined
  sessionToken()
    .then((token) => {
      if (disposed) return
      if (active) {
        timer = window.setTimeout(
          () => location.reload(),
          Math.max(0, active.until - Date.now())
        )
        if (localStorage.getItem('oidc-user') !== active.authId) {
          localStorage.setItem('oidc-user', active.authId)
          announce()
        }
      }
      onReady(Boolean(token))
    })
    .catch(() => {
      if (!disposed) onReady(false)
    })
  return () => {
    disposed = true
    window.clearTimeout(timer)
    window.removeEventListener('storage', changed)
    window.removeEventListener('pageshow', resume)
  }
}
