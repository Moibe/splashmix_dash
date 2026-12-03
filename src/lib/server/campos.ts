// Limpieza de lo que manda el navegador antes de guardarlo: nada de esto es de confianza.
export const texto = (v: unknown, max = 500): string | null =>
	typeof v === 'string' && v.trim() ? v.slice(0, max) : null;

export const entero = (v: unknown): number | null =>
	typeof v === 'number' && Number.isSafeInteger(v) ? v : null;

export const numero = (v: unknown): number | null =>
	typeof v === 'number' && Number.isFinite(v) ? v : null;

export const booleano = (v: unknown): boolean | null =>
	v === true || v === 1 ? true : v === false || v === 0 ? false : null;
