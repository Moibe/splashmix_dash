// De qué país es la cuenta → en qué idioma se le muestra la página. Lo que no esté aquí va en inglés.
const PAISES_POR_IDIOMA = {
  es: ['ES', 'MX', 'AR', 'CO', 'PE', 'VE', 'CL', 'EC', 'BO', 'PY', 'UY', 'CU', 'DO', 'CR', 'PA', 'HN', 'SV', 'NI', 'GT', 'GQ', 'PR'],
  en: ['US', 'GB', 'CA', 'AU', 'NZ', 'IE', 'IN', 'ZA', 'SG', 'PH', 'JM', 'BZ'],
  de: ['DE', 'AT', 'CH', 'LI'],
  fr: ['FR', 'BE', 'LU', 'MC', 'SN', 'CI', 'CM', 'CD', 'CG', 'GA', 'ML', 'BF', 'NE', 'TG', 'BJ', 'GN', 'MG', 'HT'],
  pt: ['BR', 'PT', 'AO', 'MZ', 'CV', 'GW', 'ST', 'TL'],
  ar: ['SA', 'AE', 'EG', 'MA', 'DZ', 'TN', 'LY', 'IQ', 'JO', 'LB', 'SY', 'KW', 'QA', 'BH', 'OM', 'YE', 'SD', 'PS', 'MR']
}

export const countryToLanguage = Object.fromEntries(
  Object.entries(PAISES_POR_IDIOMA).flatMap(([idioma, paises]) => paises.map((p) => [p, idioma]))
)

export function getLanguageByCountry(country) {
  if (!country) return 'en'
  return countryToLanguage[country.toUpperCase()] || 'en'
}
