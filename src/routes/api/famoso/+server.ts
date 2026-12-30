import { error, isHttpError, json } from '@sveltejs/kit';
import { conCaravaggio } from '$lib/estiloAutomatico';
import { prepararConNombre, prepararSinNombre, validarNombre } from '$lib/server/famosos';
import { bajarDeFlux2, faceid } from '$lib/server/imagenes';
import { conCuenta, leerJson, semillaDe, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Prueba «Famosos con Face ID» (solo administradores): el prompt de «Imagen» que menciona a un famoso, hecho
// con el InstantID de siempre (FACEID_SPACE) y la cara de la foto que da famouset.
// { prompt, nombre, sinNombre?, caravaggio?, escena?, seed?, proveedor } → { url, proveedor, segundos, pose, famoso }.
// `prompt` es siempre el que escribió la persona. Con `sinNombre: true` se usa el que preparó ./preparar, que
// en lugar del nombre lleva una descripción (es el que recibió FLUX.2); si no, el original traducido al inglés.
// Con `caravaggio: true` se le agrega el estilo automático, porque la de FLUX.2 también lo llevó.
// `escena`: la imagen que FLUX.2 acaba de hacer con ese prompt; de ella se toman la composición y dónde va
// la cara. Sin `escena`, o si en ella no se ve una cara, la pose es la de la misma foto; `pose` dice cuál se
// usó ('escena' o 'foto'). `famoso` trae el autor y la licencia de la foto.
// Con contenido explícito no se hace (lo revisa famosos.ts). Usa la cuota de una cuenta de Hugging Face; no
// gasta crédito del usuario.
export async function POST({ request }) {
	const { uid } = await exigirAdmin(request);
	const datos = await leerJson(request);
	const prompt = validarPrompt(datos.prompt);
	const nombre = validarNombre(datos.nombre);

	const [{ famoso, foto, prompt: texto }, escena] = await Promise.all([
		datos.sinNombre === true ? prepararSinNombre(prompt, nombre) : prepararConNombre(prompt, nombre),
		datos.escena === undefined ? null : bajarDeFlux2(datos.escena)
	]);
	const final = (datos.caravaggio === true && conCaravaggio(texto, 'en')) || texto;
	const crear = async (pose: Blob | null) => {
		const { resultado, proveedor, segundos } = await conCuenta(
			{ preferida: datos.proveedor, tarea: 'famoso', uid, nota: ` (${pose ? 'escena de FLUX.2' : 'pose de la foto'})` },
			(token) => faceid(foto, pose, final, semillaDe(datos.seed), token)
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
