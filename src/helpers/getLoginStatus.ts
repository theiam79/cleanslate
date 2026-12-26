import { loginKey } from './constants'
import { oidcEnabled } from './getOidcConfig'
import { isBrowser } from './isBrowser'
import { signedIn } from './oidcSession'

export const getLoginStatus = (): boolean => {
  if (oidcEnabled) return signedIn()
  if (isBrowser()) {
    const status = localStorage.getItem(loginKey) === 'true'
    return Boolean(status)
  }
  return false
}
