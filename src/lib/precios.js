// Qué precio del catálogo (static/prices-by-country.json) le toca a un país. La ventana de compra y el
// cobro usan esta misma función, para que lo que se enseña sea lo que se cobra.

// Países que usan el euro: los de la eurozona y los que lo usan sin ser miembros. En el catálogo
// comparten una sola entrada, 'EU'.
const PAISES_DEL_EURO = new Set([
  'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT',
  'NL', 'PT', 'SI', 'SK', 'AD', 'MC', 'SM', 'VA', 'ME', 'XK'
])

// Si el país no está en el catálogo (o no se sabe), se cobra el precio de México.
const PAIS_DE_RESPALDO = 'MX'

/**
 * El precio de un país: { currency, amount, price_id, clave }, donde `clave` es la entrada del catálogo
 * que se usó. Devuelve null solo si el catálogo no trae ni el país ni el respaldo.
 */
export function precioDePais(catalogo, pais) {
  const codigo = String(pais || '').trim().toUpperCase()
  const claves = [codigo, PAISES_DEL_EURO.has(codigo) ? 'EU' : null, PAIS_DE_RESPALDO]
  for (const clave of claves) {
    if (clave && catalogo?.[clave]?.price_id) return { ...catalogo[clave], clave }
  }
  return null
}
