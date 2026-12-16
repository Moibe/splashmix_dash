// A qué cuenta de Hugging Face pertenece cada token y si sigue vivo (GET /api/whoami-v2).
// Lo usan el visor de administración y el freno de los créditos (freno.ts), para saber si la cuenta es
// PRO. El resultado se guarda un rato en memoria para no preguntarle a Hugging Face cada vez.
const URL_WHOAMI = 'https://huggingface.co/api/whoami-v2';
const VIGENCIA_MS = 15 * 60 * 1000;
const VIGENCIA_FALLO_MS = 2 * 60 * 1000;

export type CuentaHf = {
	// true = Hugging Face lo acepta; false = lo rechaza (revocado o mal copiado); null = no se pudo comprobar.
	valido: boolean | null;
	usuario: string | null;
	pro: boolean | null;
	nombreToken: string | null;
	permiso: string | null;
};

const SIN_DATOS: CuentaHf = { valido: null, usuario: null, pro: null, nombreToken: null, permiso: null };
const memoria = new Map<string, { hasta: number; cuenta: CuentaHf }>();

export async function cuentaDe(token: string): Promise<CuentaHf> {
	const guardada = memoria.get(token);
	if (guardada && guardada.hasta > Date.now()) return guardada.cuenta;

	let cuenta: CuentaHf = SIN_DATOS;
	let vigencia = VIGENCIA_FALLO_MS;
	try {
		const r = await fetch(URL_WHOAMI, {
			headers: { Authorization: `Bearer ${token}` },
			signal: AbortSignal.timeout(8000)
		});
		if (r.status === 401) {
			cuenta = { ...SIN_DATOS, valido: false };
			vigencia = VIGENCIA_MS;
		} else if (r.ok) {
			const d = await r.json();
			const acceso = d?.auth?.accessToken;
			cuenta = {
				valido: true,
				usuario: typeof d?.name === 'string' ? d.name : null,
				pro: typeof d?.isPro === 'boolean' ? d.isPro : null,
				nombreToken: typeof acceso?.displayName === 'string' ? acceso.displayName : null,
				permiso: typeof acceso?.role === 'string' ? acceso.role : null
			};
			vigencia = VIGENCIA_MS;
		} else {
			console.warn('[cuentasHf] whoami HTTP', r.status);
		}
	} catch (e) {
		console.warn('[cuentasHf] whoami no respondió:', (e as Error).name);
	}
	memoria.set(token, { hasta: Date.now() + vigencia, cuenta });
	return cuenta;
}
