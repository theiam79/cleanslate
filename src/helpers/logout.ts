import firebase from 'firebase/compat/app'
import { toast } from 'react-toastify'
import { clearCache } from './clearCache'
import { clearLoginState } from './clearLoginState'
import { closeAllModals } from './closeAllModals'
import { firebaseEnabled } from './getFirebaseConfig'
import { oidcEnabled } from './getOidcConfig'
import { getStore } from './getStore'
import { isBrowser } from './isBrowser'
import { endSession } from './oidcSession'

export const logout = async (alert = true) => {
  if (oidcEnabled && isBrowser()) {
    clearCache()
    getStore().dispatch('updateUser', null)
    try {
      const response = await endSession()
      if (!response.ok) throw Error()
      window.location.replace('/')
    } catch {
      toast.error('Sign-out was not confirmed. Reconnect and sign out again.')
    }
    return
  }
  // This resets the logged-in flag
  if (isBrowser()) {
    clearCache()
    clearLoginState()
  }

  // Close the Websocket connections to save bandwidth
  const store = getStore()
  try {
    // Log out of Firebase
    if (firebaseEnabled) {
      await firebase.auth().signOut()
    }
    closeAllModals()
    store.dispatch('updateUser', null)
    if (isBrowser() && alert) {
      toast.success("You've been logged out!")
    }
  } catch (error) {
    console.log(error)
  }
}
