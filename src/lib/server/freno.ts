// El freno de los créditos prepagados de Hugging Face. Cuando a una cuenta PRO se le acaba la cuota diaria
// de ZeroGPU y tiene créditos, Hugging Face no da error: sigue generando, los cobra (1 dólar por cada 10
// minutos) y, cuando se terminan, pausa los Spaces de esa cuenta. Pasó el 2026-12-16 con moibe, la dueña
// de los de Face ID. No hay un interruptor para evitarlo, así que antes de cada llamada se lee cuánta
// cuota le queda de verdad a la cuenta y, si no alcanza para lo que va a apartar el Space, la llamada no
// sale (CuentaFrenada) y se usa otra cuenta (conCuenta, en rutas.ts).
// Solo conoce lo que se genera desde aquí: lo que alguien gaste por fuera con la misma cuenta lo ve hasta
// la siguiente lectura. Las llamadas en camino se llevan en memoria: la app corre en un solo proceso (pm2).
import { cuentaDe } from './cuentasHf';

/** A la cuenta no le alcanza la cuota de GPU: lo dijo Hugging Face al llamar al Space. */
export class CuotaAgotada extends Error {}
/** Lo dijo el freno, sin llamar al Space. */
export class CuentaFrenada extends CuotaAgotada {}

/**
 * `segundos`: lo que una llamada aparta de la cuota mientras corre, que es lo que Hugging Face compara con
 * lo que le queda a la cuenta. `gasta`: lo que cobra por cada segundo que de verdad usa la GPU.
 */
export type Aparta = { segundos: number; gasta: number };

export type CuotaReal = {
	base: number; // la de un día completo, en segundos
	restante: number;
	vuelve: string | null; // cuándo se reinicia (ISO); null = no la ha usado desde el último reinicio
	creditos: number; // segundos que ya se cobraron de los créditos desde el último reinicio
	usos: number | null; // llamadas que le quedan; null = su plan no las limita
};
// 'sin_permiso': una llave fine-grained a la que le falta leer la facturación («Billing»).
// 'rechazada': Hugging Face no acepta la llave.
export type EstadoCuota = 'ok' | 'sin_permiso' | 'rechazada' | 'sin_respuesta';
type Lectura = { hecha: number; estado: EstadoCuota; cuota: CuotaReal | null };

const URL_CUOTA = 'https://huggingface.co/api/spaces/zero-gpu/quota';
const ESPERA_MS = 5_000;
// Una lectura sirve para las llamadas que salen casi juntas. Con alguna en camino se conserva más tiempo:
// mientras corre, la cuota que reporta Hugging Face puede traer ya restado lo que apartó, y al volver a
// leerla habría que restarlo otra vez por si no.
const VIGENCIA_MS = 20_000;
const VIGENCIA_EN_CAMINO_MS = 120_000;
const VIGENCIA_FALLO_MS = 30_000;
// Lo que puede tardar en verse en la cuota una llamada que ya terminó.
const GRACIA_MS = 15_000;
// Una llamada que nunca terminó (se cortó la conexión con el Space) deja de contar.
const OLVIDO_MS = 10 * 60_000;
// Lo que se le deja sin usar a una cuenta que podría gastar créditos, por si un Space aparta más de lo que
// dice la tabla de imagenes.ts (puede cambiar su código sin avisar).
const COLCHON_S = 100;

const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Le pregunta a Hugging Face cuánta cuota le queda a la cuenta. Nunca lanza. */
export async function leerCuotaReal(token: string): Promise<Lectura> {
	const hecha = Date.now(); // la hora de la pregunta: lo que salga mientras contesta no viene descontado
	const falla = (estado: EstadoCuota, detalle: string): Lectura => {
		console.warn('[freno] no se pudo leer la cuota de una cuenta:', detalle);
		return { hecha, estado, cuota: null };
	};
	try {
		const r = await fetch(URL_CUOTA, {
			headers: { Authorization: `Bearer ${token}` },
			signal: AbortSignal.timeout(ESPERA_MS)
		});
		if (r.status === 401) return falla('rechazada', 'Hugging Face rechaza la llave');
		if (r.status === 403) return falla('sin_permiso', 'a la llave le falta permiso para leer la facturación');
		if (!r.ok) return falla('sin_respuesta', `HTTP ${r.status}`);
		const d = await r.json();
		if (!esNumero(d?.base) || !esNumero(d?.current)) return falla('sin_respuesta', 'la respuesta no trae la cuota');
		return {
			hecha,
			estado: 'ok',
			cuota: {
				base: d.base,
				restante: d.current,
				vuelve: typeof d.resetsAt === 'string' ? d.resetsAt : null,
				creditos: esNumero(d.overquotaUsed) ? d.overquotaUsed : 0,
				usos: esNumero(d.runs?.remaining) ? d.runs.remaining : null
			}
		};
	} catch (e) {
		return falla('sin_respuesta', (e as Error).name);
	}
}

type Llamada = Aparta & { inicio: number; fin: number | null };
type Memoria = { lectura: Lectura | null; leyendo: Promise<Lectura> | null; llamadas: Llamada[] };

const memoria = new Map<string, Memoria>();

function memoriaDe(token: string): Memoria {
	let m = memoria.get(token);
	if (!m) memoria.set(token, (m = { lectura: null, leyendo: null, llamadas: [] }));
	return m;
}

// Deja solo las llamadas que la última lectura no trae descontadas: las que siguen en camino y las que
// terminaron después de ella.
function limpiar(m: Memoria) {
	const hecha = m.lectura?.hecha ?? 0;
	const olvido = Date.now() - OLVIDO_MS;
	m.llamadas = m.llamadas.filter((l) => (l.fin === null ? l.inicio > olvido : l.fin + GRACIA_MS >= hecha));
}

function sirve({ lectura, llamadas }: Memoria): boolean {
	if (!lectura) return false;
	const edad = Date.now() - lectura.hecha;
	if (!lectura.cuota) return edad < VIGENCIA_FALLO_MS;
	return edad < (llamadas.some((l) => l.fin === null) ? VIGENCIA_EN_CAMINO_MS : VIGENCIA_MS);
}

async function leer(m: Memoria, token: string): Promise<Lectura> {
	limpiar(m);
	if (m.lectura && sirve(m)) return m.lectura;
	m.leyendo ??= leerCuotaReal(token).then((lectura) => {
		m.lectura = lectura;
		m.leyendo = null;
		limpiar(m);
		return lectura;
	});
	return m.leyendo;
}

// Lo que se llevaron, o se pueden llevar, esas llamadas.
function descontar(m: Memoria): number {
	let segundos = 0;
	for (const l of m.llamadas) {
		// Al terminar se cobra solo lo que usó la GPU, que no pasa de lo que duró la llamada completa.
		segundos += l.fin === null ? l.segundos : Math.min(l.segundos, Math.ceil(((l.fin - l.inicio) / 1000) * l.gasta));
	}
	return segundos;
}

// Las cuentas que ya se supo que no son PRO, por si Hugging Face deja de contestar quién es quién.
const gratuitas = new Set<string>();

// Una cuenta gratuita no puede gastar créditos: sin cuota, Hugging Face la rechaza. Si no se sabe qué plan
// tiene, se toma como que sí puede.
async function puedeGastarCreditos(token: string): Promise<boolean> {
	const { pro } = await cuentaDe(token);
	if (pro === false) gratuitas.add(token);
	if (pro === true) gratuitas.delete(token);
	return !gratuitas.has(token);
}

/** La cuota que debe quedarle a una cuenta para una llamada que aparta `segundos`. */
export function minimoPara({ segundos }: Aparta, conCreditos: boolean): number {
	return segundos + (conCreditos ? COLCHON_S : 0);
}

/**
 * Aparta la cuota de una llamada, o lanza CuentaFrenada si a la cuenta no le alcanza. Devuelve con qué
 * soltarla cuando la llamada termine, haya salido bien o no.
 */
export async function apartar(token: string, aparta: Aparta): Promise<() => void> {
	const m = memoriaDe(token);
	const [leida, conCreditos] = await Promise.all([leer(m, token), puedeGastarCreditos(token)]);
	// De aquí a que se anota la llamada no se espera nada: dos a la vez no pueden contar la misma cuota.
	const { cuota, estado } = m.lectura ?? leida;
	if (cuota) {
		const queda = Math.floor(cuota.restante - descontar(m));
		const minimo = minimoPara(aparta, conCreditos);
		if (queda < minimo) throw new CuentaFrenada(`le quedan ${Math.max(0, queda)} s de cuota y hacen falta ${minimo}`);
		if (cuota.usos !== null && cuota.usos - m.llamadas.length < 1) throw new CuentaFrenada('ya no le quedan usos por hoy');
	} else if (conCreditos) {
		throw new CuentaFrenada(`no se pudo leer su cuota (${estado}) y podría gastar créditos`);
	}
	const llamada: Llamada = { ...aparta, inicio: Date.now(), fin: null };
	m.llamadas.push(llamada);
	return () => {
		llamada.fin ??= Date.now();
	};
}

/**
 * Para /api/health: si la última vez se pudo leer la cuota de la cuenta. No espera a Hugging Face: pide
 * la lectura, si ya le toca, y contesta con la anterior ('sin_leer' si es la primera).
 */
export function estadoDeLectura(token: string): EstadoCuota | 'sin_leer' {
	const m = memoriaDe(token);
	void leer(m, token);
	return m.lectura?.estado ?? 'sin_leer';
}
