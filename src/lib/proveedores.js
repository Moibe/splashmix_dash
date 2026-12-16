// Cuentas de Hugging Face que se turnan la cuota de GPU, en orden de uso: el servidor usa la primera a la
// que le alcance la cuota (conCuenta en src/lib/server/rutas.ts).
// Aquí solo van los nombres: los tokens viven en el .env del servidor (HF_TOKEN_<PROVEEDOR>)
// y solo los lee src/lib/server, nunca el navegador.
// moibe va al final porque es la dueña de los Spaces de Face ID: si sus créditos se acaban, Hugging Face
// los pausa (pasó el 2026-12-16; desde entonces hay un freno, src/lib/server/freno.ts).
export const proveedores = ['servidoria', 'irina', 'sosa', 'buzzword', 'sun', 'desarrolloia', 'moibe']

// Segundos que se le restan al contador de una cuenta por cada imagen (un estimado).
export const process_cost = 12

// Segundos con que se recarga cada día el contador de cada cuenta: 1500 las PRO, 210 las demás.
// Quien lo decide es el repo sulku_cuota (dailyRenew.py); aquí se repite solo para mostrarlo en
// /admin. Si allá cambia, hay que cambiarlo aquí.
export const cuota_diaria = {
  moibe: 1500,
  servidoria: 1500,
  sun: 1500,
  sosa: 1500,
  irina: 210,
  desarrolloia: 210,
  buzzword: 210
}

// Recarga diaria de una cuenta. Si todavía no está en la lista de arriba, la que le toca por su plan.
export function cuotaDiariaDe(nombre, esPro = false) {
  return cuota_diaria[nombre] ?? (esPro ? 1500 : 210)
}

// Imágenes que todavía alcanza a dar un contador: la página solo sugiere una cuenta si le quedan MÁS
// segundos de los que cuesta una imagen (ver cuentaSugerida en firebase.js).
export function imagenesPosibles(segundos) {
  return segundos > process_cost ? Math.ceil((segundos - process_cost) / process_cost) : 0
}
