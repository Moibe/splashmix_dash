import { error, isHttpError, json } from '@sveltejs/kit';
import { buscarFamoso } from '$lib/server/famosos';
import { bajarDeFlux2, faceid } from '$lib/server/imagenes';
import { clasificar, traducirPrompt } from '$lib/server/openai';
import { conCuenta, leerJson, semillaDe, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Prueba «Famosos con Face ID» (solo administradores): el prompt de «Imagen» que menciona a un famoso, hecho
// con el InstantID de siempre (FACEID_SPACE) y la cara de la foto que da famouset.
// { prompt, nombre, escena?, seed?, proveedor } → { url, proveedor, segundos, pose, famoso }.
// `escena`: la imagen que FLUX.2 acaba de hacer con ese prompt; de ella se toman la composición y dónde va
// la cara. Sin `escena`, o si en ella no se ve una cara, la pose es la de la misma foto; `pose` dice cuál se
// usó ('escena' o 'foto'). `famoso` trae el autor y la licencia de la foto.
// Con contenido explícito no se hace, y eso lo revisa el servidor: se trata de la cara de personas reales.
// Si no se pudo revisar, tampoco. Usa la cuota de una cuenta de Hugging Face; no gasta crédito del usuario.
export async function POST({ request }) {
	const { uid } = await exigirAdmin(request);
	const datos = await leerJson(request);
	const prompt = validarPrompt(datos.prompt);
	const nombre = typeof datos.nombre === 'string' ? datos.nombre.trim() : '';
	if (!nombre || nombre.length > 100) error(400, { message: 'Falta el nombre del famoso', motivo: 'formato' });

	const revision = await clasificar(prompt);
	if (!revision.ok) error(503, { message: 'No se pudo revisar el prompt con OpenAI, y sin eso no se usa la cara de un famoso.', motivo: 'famoso' });
	if (revision.labels.includes('explicit')) error(422, { message: 'Con contenido explícito no se usa la cara de un famoso.', motivo: 'famoso' });

	const [{ famoso, foto }, ingles, escena] = await Promise.all([
		buscarFamoso(nombre),
		// El modelo de InstantID (SDXL) entiende mucho mejor el inglés. Si no se puede, va el prompt tal cual.
		traducirPrompt(prompt),
		datos.escena === undefined ? null : bajarDeFlux2(datos.escena)
	]);
	const crear = async (pose: Blob | null) => {
		const { resultado, proveedor, segundos } = await conCuenta(
			{ preferida: datos.proveedor, tarea: 'famoso', uid, nota: ` (${pose ? 'escena de FLUX.2' : 'pose de la foto'})` },
			(token) => faceid(foto, pose, ingles.prompt ?? prompt, semillaDe(datos.seed), token)
		);
		return json({ ...resultado, proveedor, segundos, pose: pose ? 'escena' : 'foto', famoso });
	};
	const esMotivo = (e: unknown, motivo: string) => isHttpError(e) && e.body.motivo === motivo;
	try {
		return await crear(escena).catch((e) => {
			// En la imagen de FLUX.2 no se ve una cara (sale de lejos, de espaldas o tapada): va con la pose de su foto.
			if (escena && esMotivo(e, 'sin_cara_pose')) return crear(null);
			throw e;
		});
	} catch (e) {
		// El aviso de siempre pide subir otra foto; aquí nadie subió ninguna.
		if (esMotivo(e, 'sin_cara')) error(502, { message: `En la foto que dio famouset no se distingue la cara de ${famoso.nombre}.`, motivo: 'famoso' });
		throw e;
	}
}
