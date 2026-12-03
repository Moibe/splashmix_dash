// Cuentas de Hugging Face que se turnan la cuota de GPU, en orden de uso.
// Aquí solo van los nombres: los tokens viven como secretos del servidor intermedio
// (HF_TOKEN_<PROVEEDOR>), nunca en este sitio.
export const proveedores = ['moibe', 'irina', 'sosa', 'buzzword', 'sun', 'servidoria', 'desarrolloia']

// Segundos de GPU que cuesta una imagen, margen para el encendido preventivo y costo del crédito "costo".
export const process_cost = 12
export const process_margin = 60
export const api_cost = 300
