// Cuentas de Hugging Face que se turnan la cuota de GPU, en orden de uso.
// Aquí solo van los nombres: los tokens viven en el .env del servidor (HF_TOKEN_<PROVEEDOR>)
// y solo los lee src/lib/server, nunca el navegador.
export const proveedores = ['moibe', 'irina', 'sosa', 'buzzword', 'sun', 'servidoria', 'desarrolloia']

// Segundos de GPU que cuesta una imagen, margen para el encendido preventivo y costo del crédito "costo".
export const process_cost = 12
export const process_margin = 60
export const api_cost = 300
