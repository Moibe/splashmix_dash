import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { apartarImagen, cerrarImagen, cupoDe, ipDe, rechazarGratis } from '$lib/server/gratis';
import { CuotaAgotada, generar } from '$lib/server/imagenes';
import { exigirReto } from '$lib/server/reto';
import { errorDeSpace, leerJson, tokenDe, validarPrompt } from '$lib/server/rutas';
import { esAdmin, exigirUsuario } from '$lib/server/sesion';
import { registrarUso } from '$lib/server/uso';

// { prompt, seed, randomize_seed, proveedor } → { url, seed } con FLUX.2 y el token del proveedor.
// Si el proveedor se quedó sin cuota responde 429 con motivo 'cuota_gpu'.
// Sin cuenta (sesión anónima) la imagen sale de las gratis (ver gratis.ts): se aparta antes de llamar
// al Space, nunca usa la cuenta "costo" (es crédito pagado) y la respuesta trae además { gratis }, lo
// que le queda. Si está activa la verificación anti-robots (reto.ts), antes tuvo que pasarla.
// `reescribir: true` (que el Space enriquezca el prompt) solo lo atiende para un administrador: es la
// comparación «Los dos lo reescriben» de la bandera «Comparar con FLUX.3».
export async function POST(event) {
	const usuario = await exigirUsuario(event.request, { anonimo: true });
	const { uid, anonimo } = usuario;
	const datos = await leerJson(event.request);
	const prompt = validarPrompt(datos.prompt);
	if (anonimo && String(datos.proveedor).trim().toLowerCase() === 'costo') rechazarGratis('gratis_capacidad');
	const token = tokenDe(datos.proveedor);
	const seed = Number.isInteger(datos.seed) && (datos.seed as number) >= 0 ? (datos.seed as number) : 0;
	const aleatoria = datos.randomize_seed !== false;
	const reescribir = datos.reescribir === true && !anonimo && esAdmin(usuario);
	if (anonimo) exigirReto(db, uid);
	const ip = anonimo ? ipDe(event) : '';
	const apartada = anonimo ? apartarImagen(db, uid, ip) : null;

	const inicio = Date.now();
	try {
		const resultado = await generar(prompt, seed, aleatoria, token, reescribir);
		const segundos = (Date.now() - inicio) / 1000;
		console.info(`[generar] ok con ${datos.proveedor} en ${segundos.toFixed(1)}s${anonimo ? ' (gratis, sin cuenta)' : ''}`);
		registrarUso(datos.proveedor, 'generar', 'ok', uid, segundos);
		if (apartada === null) return json(resultado);
		cerrarImagen(db, apartada, 'ok');
		return json({ ...resultado, gratis: cupoDe(db, uid, ip) });
	} catch (e) {
		const sinCuota = e instanceof CuotaAgotada;
		registrarUso(datos.proveedor, 'generar', sinCuota ? 'cuota' : 'error', uid, (Date.now() - inicio) / 1000);
		if (apartada !== null) cerrarImagen(db, apartada, sinCuota ? 'cuota' : 'error');
		errorDeSpace(e, 'generar', datos.proveedor);
	}
}
