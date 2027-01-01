import { error, isHttpError, json } from '@sveltejs/kit';
import { FACEID_DUO_SPACE } from '$lib/server/config';
import { prepararConNombre, prepararSinNombre, validarNombres } from '$lib/server/famosos';
import { bajarDeFlux2, estiloDe, faceid } from '$lib/server/imagenes';
import { porQueNoGenera } from '$lib/server/laboratorio';
import { quedaronAlReves } from '$lib/server/openai';
import { conCuenta, leerJson, semillaDe, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Prueba «Famosos con Face ID» (solo administradores): el prompt de «Imagen» que menciona a un famoso, o a varios (van
// las dos primeras personas), hecho con InstantID y las caras de las fotos que da famouset.
// { prompt, nombres, sinNombre?, escena?, estilo?, seed?, proveedor } → { url, proveedor, segundos, pose, famosos }.
// `prompt` es siempre el que escribió la persona. Con `sinNombre: true` se usa el que preparó ./preparar, que
// en lugar de cada nombre lleva una descripción (es el que recibió FLUX.2); si no, el original traducido al inglés, y
// entonces con más de dos personas no se hace: la tercera sigue en el prompt.
// `escena`: la imagen que FLUX.2 acaba de hacer con ese prompt; de ella se toman la composición y dónde van
// las caras. Con un famoso la hace el InstantID de siempre (FACEID_SPACE) y, sin `escena`, o si en ella no se ve
// una cara, la pose es la de la misma foto; `pose` dice cuál se usó ('escena' o 'foto'). Con dos la hace el de dos
// caras (FACEID_DUO_SPACE), que siempre la necesita. `famosos` trae el autor y la licencia de cada foto; con dos, el
// primero es el de la izquierda. `estilo`: 'manga', 'oleo' o 'anime'.
// Con contenido explícito no se hace (lo revisa famosos.ts). Usa la cuota de una cuenta de Hugging Face; no
// gasta crédito del usuario.
export async function POST({ request }) {
	const { uid } = await exigirAdmin(request);
	const datos = await leerJson(request);
	const prompt = validarPrompt(datos.prompt);
	const nombres = validarNombres(datos.nombres);
	const estilo = estiloDe(datos.estilo);
	const sinNombre = datos.sinNombre === true;

	const [{ personas, prompt: texto }, escena] = await Promise.all([
		sinNombre ? prepararSinNombre(prompt, nombres) : prepararConNombre(prompt, nombres),
		datos.escena === undefined ? null : bajarDeFlux2(datos.escena)
	]);
	const seed = semillaDe(datos.seed);
	const conNota = (nota: string, llamada: (token: string) => Promise<{ url: string }>) =>
		conCuenta({ preferida: datos.proveedor, tarea: 'famoso', uid, nota: ` (${nota}${estilo ? `, ${estilo}` : ''})` }, llamada);
	const esMotivo = (e: unknown, ...motivos: string[]) => isHttpError(e) && motivos.includes(e.body.motivo ?? '');
	// Los avisos de siempre piden subir otra foto; aquí nadie subió ninguna.
	const sinCara = (nombre: string) => error(502, { message: `En la foto que dio famouset no se distingue la cara de ${nombre}.`, motivo: 'famoso' });

	if (personas.length === 2) {
		if (!escena) error(400, { message: 'Con dos personas hace falta la imagen de FLUX.2', motivo: 'imagen' });
		const [alReves, noGenera] = await Promise.all([
			// Solo el prompt sin nombres dice quién va en cada lado.
			sinNombre && quedaronAlReves(escena, texto),
			porQueNoGenera(FACEID_DUO_SPACE(), false)
		]);
		if (noGenera) error(503, { message: noGenera, motivo: 'famoso' });
		const [izquierda, derecha] = alReves ? [...personas].reverse() : personas;
		try {
			const { resultado, proveedor, segundos } = await conNota(`dos, escena de FLUX.2${alReves ? ' al revés' : ''}`, (token) =>
				faceid(izquierda.foto, escena, texto, seed, token, { src: FACEID_DUO_SPACE(), cara2: derecha.foto, estilo })
			);
			return json({ ...resultado, proveedor, segundos, pose: 'escena', famosos: [izquierda.famoso, derecha.famoso] });
		} catch (e) {
			if (esMotivo(e, 'sin_cara')) sinCara(izquierda.famoso.nombre);
			if (esMotivo(e, 'sin_cara2')) sinCara(derecha.famoso.nombre);
			if (esMotivo(e, 'pose_sin_dos', 'sin_cara_pose')) {
				error(502, { message: 'En la imagen de FLUX.2 no se ven bien las dos caras, y sin eso no se sabe dónde va cada una. Pide en el prompt que salgan de frente o más de cerca.', motivo: 'famoso' });
			}
			throw e;
		}
	}

	const [{ famoso, foto }] = personas;
	const crear = async (pose: Blob | null) => {
		const { resultado, proveedor, segundos } = await conNota(pose ? 'escena de FLUX.2' : 'pose de la foto', (token) => faceid(foto, pose, texto, seed, token, { estilo }));
		return json({ ...resultado, proveedor, segundos, pose: pose ? 'escena' : 'foto', famosos: [famoso] });
	};
	try {
		return await crear(escena).catch((e) => {
			// En la imagen de FLUX.2 no se ve una cara (sale de lejos, de espaldas o tapada): va con la pose de su foto.
			if (escena && esMotivo(e, 'sin_cara_pose')) return crear(null);
			throw e;
		});
	} catch (e) {
		if (esMotivo(e, 'sin_cara')) sinCara(famoso.nombre);
		throw e;
	}
}
