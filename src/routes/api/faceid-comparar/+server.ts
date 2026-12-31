import { error, isHttpError, json } from '@sveltejs/kit';
import { FACEID_DUO_SPACE, FACEID_REALVIS_SPACE, MAX_IMAGEN_BYTES } from '$lib/server/config';
import { faceidFlux3Pro } from '$lib/server/fal';
import { estiloDe, faceid, faceidFlux2, faceidKlein, faceidPulid } from '$lib/server/imagenes';
import { modeloCargado, porQueNoGenera, spaceDeCasilla } from '$lib/server/laboratorio';
import { conCuenta, errorDeSpace, semillaDe, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Comparación de Face ID (solo administradores; banderas «Face ID: comparar con …»).
// multipart cara, pose, prompt, proveedor, modelo ('pulid' | 'flux2' | 'klein' | 'realvis' | 'lab' | 'duo' | 'pro') → { url, proveedor, segundos }.
// PuLID solo usa la cara; FLUX.2 y Klein reciben las dos fotos como referencia (Klein, además, la
// `proporcion` ancho/alto de la de pose, para su encuadre); 'realvis' es el mismo
// InstantID con RealVisXL de modelo base (FACEID_REALVIS_SPACE); 'lab' es una casilla del laboratorio
// (campo `casilla`, desde 1) y además devuelve `modelo`, el modelo base que dice tener cargado.
// Los InstantID usan la `seed` que mande la página (la misma que la imagen principal), para que lo
// único distinto entre ellos sea el modelo base; y el mismo `estilo` que ella, si lo lleva (a los demás modelos
// no se les pasa). Usan la cuota de GPU de una cuenta de Hugging Face, como
// la imagen de InstantID (ver conCuenta), pero no gastan crédito del usuario. 'pro' es FLUX.3 Image: también
// recibe las dos fotos y la `proporcion`, pero lo genera fal.ai y lo paga FAL_KEY, no esa cuota.
// `cara2` (prueba «Face ID: dos caras»): la foto de otra persona. 'duo' es el InstantID de dos caras
// (FACEID_DUO_SPACE): la exige, y pone a la de `cara` donde está la cara izquierda de la foto de pose y a
// la de `cara2` donde está la derecha, con la misma `seed` que los demás InstantID. A los demás modelos
// no se les pasa: siguen con una sola cara.
const TAREAS = { pulid: 'faceid_pulid', flux2: 'faceid_flux2', klein: 'faceid_klein', realvis: 'faceid_realvis', lab: 'faceid_lab', duo: 'faceid_duo' } as const;

export async function POST({ request }) {
	const { uid } = await exigirAdmin(request);
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		error(400, { message: 'Se esperaba un formulario multipart', motivo: 'formato' });
	}
	const modelo = form.get('modelo');
	if (typeof modelo !== 'string' || (modelo !== 'pro' && !Object.hasOwn(TAREAS, modelo))) error(400, { message: 'Modelo desconocido', motivo: 'formato' });
	const cara = form.get('cara');
	const pose = form.get('pose');
	if (!(cara instanceof Blob) || !(pose instanceof Blob) || !cara.size || !pose.size) {
		error(400, { message: 'Faltan las imágenes', motivo: 'imagen' });
	}
	if (cara.size > MAX_IMAGEN_BYTES || pose.size > MAX_IMAGEN_BYTES) {
		error(413, { message: 'Imagen demasiado grande (máximo 10 MB)', motivo: 'imagen' });
	}
	const prompt = validarPrompt(form.get('prompt'));
	const segunda = form.get('cara2');
	if (segunda !== null && (!(segunda instanceof Blob) || !segunda.size)) {
		error(400, { message: 'La segunda cara no es una imagen', motivo: 'imagen' });
	}
	if (segunda && segunda.size > MAX_IMAGEN_BYTES) {
		error(413, { message: 'Imagen demasiado grande (máximo 10 MB)', motivo: 'imagen' });
	}
	if (modelo === 'duo' && !segunda) error(400, { message: 'Falta la segunda cara', motivo: 'imagen' });
	// Solo el InstantID de dos caras la usa.
	const cara2 = modelo === 'duo' ? segunda : null;
	const dosCaras = cara2 ? ' (dos caras)' : '';
	if (modelo === 'pro') {
		const inicio = Date.now();
		try {
			const resultado = await faceidFlux3Pro(cara, pose, prompt, Number(form.get('proporcion')));
			const segundos = (Date.now() - inicio) / 1000;
			console.info(`[faceid_flux3pro] ok con fal.ai en ${segundos.toFixed(1)}s`);
			return json({ ...resultado, segundos });
		} catch (e) {
			if (isHttpError(e)) throw e; // falta FAL_KEY
			errorDeSpace(e, 'faceid_flux3pro', 'fal.ai');
		}
	}
	const tarea = TAREAS[modelo as keyof typeof TAREAS];
	const seed = semillaDe(form.get('seed'));
	const estilo = estiloDe(form.get('estilo'));
	// La casilla del laboratorio: si su Space no existe o se está reiniciando, se dice sin esperar.
	const space = modelo === 'lab' ? spaceDeCasilla(form.get('casilla')) : null;
	// Lo mismo con el Space de dos caras.
	const revisar = space ?? (modelo === 'duo' ? FACEID_DUO_SPACE() : null);
	if (revisar) {
		const motivo = await porQueNoGenera(revisar, modelo === 'lab');
		if (motivo) error(503, { message: motivo, motivo: 'lab' });
	}

	const generar = (token: string) => {
		if (modelo === 'pulid') return faceidPulid(cara, prompt, token);
		if (modelo === 'flux2') return faceidFlux2(cara, pose, prompt, token);
		if (modelo === 'klein') return faceidKlein(cara, pose, prompt, token, Number(form.get('proporcion')));
		if (modelo === 'duo') return faceid(cara, pose, prompt, seed, token, { src: FACEID_DUO_SPACE(), cara2, estilo });
		return faceid(cara, pose, prompt, seed, token, { src: space ?? FACEID_REALVIS_SPACE(), estilo });
	};
	const [{ resultado, proveedor, segundos }, base] = await Promise.all([
		conCuenta({ preferida: form.get('proveedor'), tarea, uid, nota: space ? ` (${space})` : dosCaras }, generar),
		// El modelo que tiene cargado la casilla se pregunta a la par: no usa GPU ni cola.
		space ? modeloCargado(space) : null
	]);
	return json({ ...resultado, proveedor, segundos, ...(space ? { modelo: base?.modelo ?? null } : {}) });
}
