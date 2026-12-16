// Cuentas de Hugging Face que se turnan la cuota de GPU, en orden de uso.
// Aquí solo van los nombres: los tokens viven en el .env del servidor (HF_TOKEN_<PROVEEDOR>)
// y solo los lee src/lib/server, nunca el navegador.
// moibe va al final porque es la dueña de los Spaces de Face ID: si una cuenta PRO se pasa de su cuota diaria
// y tiene créditos, Hugging Face los gasta sin dar error, y al acabarse pausa sus Spaces (pasó el 2026-12-16).
export const proveedores = ['servidoria', 'irina', 'sosa', 'buzzword', 'sun', 'desarrolloia', 'moibe']

// Segundos de GPU que cuesta una imagen, margen para el encendido preventivo y costo del crédito "costo".
export const process_cost = 12
export const process_margin = 60
export const api_cost = 300

// Segundos con que se recarga cada día el contador de cada cuenta: 1500 las PRO, 210 las demás.
// Quien lo decide es el repo sulku_cuota (dailyRenew.py); aquí se repite solo para dibujar los
// medidores de /admin. Si allá cambia, hay que cambiarlo aquí.
export const cuota_diaria = {
  moibe: 1500,
  servidoria: 1500,
  sun: 1500,
  sosa: 1500,
  irina: 210,
  desarrolloia: 210,
  buzzword: 210
}

// Recarga diaria de una cuenta. Si todavía no está en la lista de arriba, la que le toca por su
// plan en Hugging Face (ZeroGPU da 25 minutos al día a las PRO y 3.5 a las demás).
export function cuotaDiariaDe(nombre, esPro = false) {
  return cuota_diaria[nombre] ?? (esPro ? 1500 : 210)
}

// Imágenes que todavía alcanza a dar un contador: la app solo usa una cuenta si le quedan MÁS
// segundos de los que cuesta una imagen (ver revisorCuotas en firebase.js).
export function imagenesPosibles(segundos) {
  return segundos > process_cost ? Math.ceil((segundos - process_cost) / process_cost) : 0
}
