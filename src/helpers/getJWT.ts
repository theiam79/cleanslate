import firebase from 'firebase/compat/app'
import { firebaseEnabled } from './getFirebaseConfig'
import { oidcEnabled } from './getOidcConfig'
import { handleError } from './handleError'
import { sessionToken } from './oidcSession'

export const getJWT = async (): Promise<string> => {
  if (oidcEnabled) return sessionToken()
  if (firebaseEnabled) {
    try {
      const JWT = await firebase.auth().currentUser?.getIdToken()
      return JWT || ''
    } catch (error) {
      handleError(error as Error)
      return ''
    }
  } else {
    return localStorage.getItem('JWT') || ''
  }
}
