// Los dos servicios por los que pasa una compra, cada uno con su copia de pruebas: «cobro» (Stripe Kraken)
// abre la página de pago y «acceso» recibe el aviso de Stripe y le da el acceso a quien pagó. Son Spaces
// gratuitos de Hugging Face, que se duermen a las 48 horas sin uso: dormido, el primero deja esperando a
// quien pica «Comprar», y al segundo se le puede pasar el aviso, que Stripe repite hasta más tarde. Para
// que no se duerman, el servidor los visita cada tres horas. Si aun así encuentra uno dormido, la misma
// visita lo despierta: Hugging Face la deja esperando mientras arranca (unos 20 segundos) y luego contesta.
import { setTimeout as esperar } from 'node:timers/promises';

const SERVICIOS = {
	cobro: 'https://moibe-stripe-kraken-prod.hf.space/health',
	acceso: 'https://moibe-stripe-fastapi-docker-prod.hf.space/',
	cobro_pruebas: 'https://moibe-stripe-kraken-dev.hf.space/health',
	acceso_pruebas: 'https://moibe-stripe-fastapi-docker-dev.hf.space/'
};
type Servicio = keyof typeof SERVICIOS;

const CADA_MS = 3 * 60 * 60_000;
// Si uno no contestó, la siguiente visita es pronto: pudo ser un tropiezo de la red o que esté reiniciando.
const REINTENTO_MS = 10 * 60_000;
const ESPERA_MS = 90_000;
// Despierto contesta en menos de un segundo. Más de esto es que estaba dormido y arrancó con la visita.
const DORMIDO_MS = 5_000;

type Estado = {
	contesta: boolean;
	visita: string; // cuándo fue la última (ISO)
	// Visitas que lo encontraron dormido desde que arrancó el servidor. Hugging Face no aclara qué cuenta como
	// uso; si esto crece, las visitas no bastan para mantenerlo despierto.
	dormido: number;
};
const estados = new Map<Servicio, Estado>();

async function visitar(nombre: Servicio): Promise<boolean> {
	const inicio = Date.now();
	let falla: string | null = null;
	try {
		const r = await fetch(SERVICIOS[nombre], { signal: AbortSignal.timeout(ESPERA_MS) });
		await r.arrayBuffer();
		// En pausa o con una falla al arrancar, Hugging Face contesta 503 en su lugar.
		if (!r.ok) falla = `HTTP ${r.status}`;
	} catch (e) {
		falla = (e as Error).name;
	}
	const antes = estados.get(nombre);
	const tardo = Date.now() - inicio;
	const dormido = !falla && tardo > DORMIDO_MS;
	estados.set(nombre, {
		contesta: !falla,
		visita: new Date().toISOString(),
		dormido: (antes?.dormido ?? 0) + (dormido ? 1 : 0)
	});
	// Solo los cambios, para no llenar el registro mientras dure la falla.
	if (falla && antes?.contesta !== false) console.warn(`[pagos] el servicio «${nombre}» no contesta: ${falla}`);
	if (!falla && antes?.contesta === false) console.log(`[pagos] el servicio «${nombre}» ya contesta`);
	if (dormido) console.log(`[pagos] el servicio «${nombre}» estaba dormido: tardó ${Math.round(tardo / 1000)} s en contestar`);
	return !falla;
}

async function cuidar(nombre: Servicio) {
	for (;;) {
		const contesta = await visitar(nombre);
		// ref: false = la espera no detiene al proceso cuando pm2 lo apaga.
		await esperar(contesta ? CADA_MS : REINTENTO_MS, undefined, { ref: false });
	}
}

/** Empieza las visitas. Se llama una vez, al arrancar el servidor; no espera a que contesten. */
export function mantenerDespiertos() {
	for (const nombre of Object.keys(SERVICIOS) as Servicio[]) void cuidar(nombre);
}

/** Para /api/health: cómo le fue a la última visita de cada uno (null = todavía no termina la primera). */
export function estadoServicios(): Record<string, Estado | null> {
	return Object.fromEntries(Object.keys(SERVICIOS).map((n) => [n, estados.get(n as Servicio) ?? null]));
}
