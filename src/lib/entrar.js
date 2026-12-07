// Entrar con Google. Si quien entra venía usando las imágenes gratis sin cuenta (sesión anónima), esa
// sesión se convierte en su cuenta de Google con el mismo uid, así que lo que creó sin cuenta queda a
// su nombre. Si esa cuenta de Google ya existía, simplemente se entra con ella.
import { GoogleAuthProvider, linkWithPopup, signInWithCredential, signInWithPopup } from 'firebase/auth'
import { auth } from './firebase'
import { publicarSesion } from './authStore'

export async function entrarConGoogle() {
  const proveedor = new GoogleAuthProvider()
  const actual = auth.currentUser
  if (!actual?.isAnonymous) return (await signInWithPopup(auth, proveedor)).user

  try {
    const { user } = await linkWithPopup(actual, proveedor)
    // Trae el correo, el nombre y la foto de la cuenta de Google al usuario de esta sesión, y un token
    // nuevo: el servidor distingue la sesión anónima de la de Google por lo que dice el token.
    await user.reload().catch(() => {})
    await user.getIdToken(true).catch(() => {})
    publicarSesion(auth.currentUser)
    return user
  } catch (err) {
    if (err?.code === 'auth/credential-already-in-use') {
      const credencial = GoogleAuthProvider.credentialFromError(err)
      if (credencial) return (await signInWithCredential(auth, credencial)).user
    }
    throw err
  }
}
