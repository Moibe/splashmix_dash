import { error, isHttpError, json } from '@sveltejs/kit';
import { FACEID_REALVIS_SPACE, FACEID_SPACE } from '$lib/server/config';
import { buscarFamoso } from '$lib/server/famosos';
import { bajarDeFlux2, faceid } from '$lib/server/imagenes';
import { clasificar, traducirPrompt } from '$lib/server/openai';
import { conCuenta, leerJson, semillaDe, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Prueba «Famosos con Face ID» (solo administradores): el prompt de «Imagen» que menciona a un famoso, hecho
// con InstantID y la cara de la foto que da famouset.
// { prompt, nombre, base ('instantid' | 'realvis'), escena?, seed?, proveedor } → { url, proveedor, segundos, famoso }.
// `escena`: la imagen que FLUX.2 acaba de hacer con ese prompt; de ella se toman la composición y dónde va
// la cara. Sin `escena`, la pose es la de la misma foto. `famoso` trae el autor y la licencia de la foto.
// Con contenido explícito no se hace, y eso lo revisa el servidor: se trata de la cara de personas reales.
// Si no se pudo revisar, tampoco. Usa la cuota de una cuenta de Hugging Face; no gasta crédito del usuario.
const BASES = { instantid: FACEID_SPACE, realvis: FACEID_REALVIS_SPACE } as const;

export async function POST({ request }) {
	const { uid } = await exigirAdmin(request);
	const datos = await leerJson(request);
	const prompt = validarPrompt(datos.prompt);
	const nombre = typeof datos.nombre === 'string' ? datos.nombre.trim() : '';
	if (!nombre || nombre.length > 100) error(400, { message: 'Falta el nombre del famoso', motivo: 'formato' });
	if (typeof datos.base !== 'string' || !Object.hasOwn(BASES, datos.base)) error(400, { message: 'Modelo desconocido', motivo: 'formato' });
	const space = BASES[datos.base as keyof typeof BASES]();
	const conEscena = datos.escena !== undefined;

	const revision = await clasificar(prompt);
	if (!revision.ok) error(503, { message: 'No se pudo revisar el prompt con OpenAI, y sin eso no se usa la cara de un famoso.', motivo: 'famoso' });
	if (revision.labels.includes('explicit')) error(422, { message: 'Con contenido explícito no se usa la cara de un famoso.', motivo: 'famoso' });

	const [{ famoso, foto }, ingles, pose] = await Promise.all([
		buscarFamoso(nombre),
		// El modelo de InstantID (SDXL) entiende mucho mejor el inglés. Si no se puede, va el prompt tal cual.
		traducirPrompt(prompt),
		conEscena ? bajarDeFlux2(datos.escena) : null
	]);
	try {
		const { resultado, proveedor, segundos } = await conCuenta(
			{ preferida: datos.proveedor, tarea: 'famoso', uid, nota: ` (${datos.base}, ${conEscena ? 'escena de FLUX.2' : 'pose de la foto'})` },
			(token) => faceid(foto, pose, ingles.prompt ?? prompt, semillaDe(datos.seed), token, space)
		);
		return json({ ...resultado, proveedor, segundos, famoso });
	} catch (e) {
		// Los avisos de siempre piden subir otra foto; aquí nadie subió ninguna.
		if (isHttpError(e) && e.body.motivo === 'sin_cara') {
			error(502, { message: `En la foto que dio famouset no se distingue la cara de ${famoso.nombre}.`, motivo: 'famoso' });
		}
		if (isHttpError(e) && e.body.motivo === 'sin_cara_pose') {
			error(502, { message: `En la imagen de FLUX.2 no se ve una cara donde poner la de ${famoso.nombre}: sale de lejos, de espaldas o tapada.`, motivo: 'famoso' });
		}
		throw e;
	}
}
