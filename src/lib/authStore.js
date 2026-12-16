import { writable } from 'svelte/store'
import { auth } from './firebase'
import { registrarNuevoUsuario } from './firebase'
import { medir } from './analitica'
import { onAuthStateChanged } from 'firebase/auth'

// `user`: la cuenta de Google con la que se entró, o null. Una sesión anónima (la de las imágenes
// gratis sin cuenta) no cuenta como usuario: para la página es alguien sin sesión, sin documento en
// Firestore, sin créditos ni oferta de compra. Esa sesión va aparte, en `anonimo`.
export const user = writable(null)
export const anonimo = writable(null)
export const loading = writable(true)

// También la llama entrar.js: al convertir la sesión anónima en la cuenta de Google el usuario no
// cambia, así que Firebase no avisa por onAuthStateChanged.
export function publicarSesion(currentUser) {
  if (currentUser && !currentUser.isAnonymous) {
    // Registrar si es nuevo usuario
    registrarNuevoUsuario(currentUser).then((esNuevo) => {
      if (esNuevo) medir('user_signup')
    })
    user.set(currentUser)
    anonimo.set(null)
  } else {
    user.set(null)
    anonimo.set(currentUser ?? null)
  }
  loading.set(false)
}

// Escucha cambios en la autenticación
onAuthStateChanged(auth, publicarSesion)
