// Revisa en Hugging Face que un repo sirva de modelo base para el laboratorio de InstantID: que sea
// público, SDXL y en formato diffusers (lo que carga StableDiffusionXLInstantIDPipeline.from_pretrained).
// Así un nombre mal escrito no deja a una casilla en error tras reiniciar.
// Sin imports de SvelteKit, para poder probarlo suelto.

const HF = 'https://huggingface.co';

// usuario/repo, con las letras que acepta Hugging Face.
export const FORMA_MODELO = /^[A-Za-z0-9][\w.-]{0,95}\/[\w.-]{1,96}$/;

// Lo que el Space carga del repo: si todas tienen su versión fp16, se pide esa (pesa la mitad).
const COMPONENTES = ['unet', 'vae', 'text_encoder', 'text_encoder_2'];

export class ModeloNoSirve extends Error {}

export type ModeloRevisado = { modelo: string; variante: string | null };

export async function revisarModeloSdxl(entrada: string, pedir: typeof fetch = fetch): Promise<ModeloRevisado> {
	// Acepta también el enlace completo: https://huggingface.co/usuario/repo
	const modelo = entrada
		.trim()
		.replace(/^https?:\/\/huggingface\.co\//i, '')
		.replace(/\/+$/, '');
	if (!FORMA_MODELO.test(modelo) || modelo.split('/').some((parte) => /^\.+$/.test(parte))) {
		throw new ModeloNoSirve('Escribe el modelo como usuario/repo, por ejemplo RunDiffusion/Juggernaut-XL-v9.');
	}

	const r = await pedir(`${HF}/api/models/${modelo}`, { signal: AbortSignal.timeout(15_000) });
	if (r.status === 401 || r.status === 404) {
		throw new ModeloNoSirve(`${modelo} no existe en Hugging Face o es privado.`);
	}
	if (!r.ok) throw new Error(`Hugging Face respondió HTTP ${r.status} al buscar ${modelo}`);
	const info = (await r.json()) as { id?: string; gated?: unknown; siblings?: { rfilename: string }[] };
	if (info.gated) {
		throw new ModeloNoSirve(`${modelo} pide aceptar condiciones para bajarlo (gated): el Space no podría cargarlo.`);
	}
	const archivos = (info.siblings ?? []).map((s) => s.rfilename);
	if (!archivos.includes('model_index.json')) {
		throw new ModeloNoSirve(
			`${modelo} no está en formato diffusers (le falta model_index.json). Suele ser un solo archivo .safetensors, que el Space no sabe cargar.`
		);
	}

	const indice = await pedir(`${HF}/${modelo}/resolve/main/model_index.json`, { signal: AbortSignal.timeout(15_000) });
	if (!indice.ok) throw new Error(`No se pudo leer model_index.json de ${modelo}: HTTP ${indice.status}`);
	const clases = (await indice.json()) as Record<string, unknown>;
	const clase = String(clases._class_name ?? '');
	if (!clase.startsWith('StableDiffusionXL') || !clases.unet || !clases.text_encoder_2) {
		throw new ModeloNoSirve(`${modelo} no es un modelo SDXL (su pipeline es ${clase || 'desconocido'}). InstantID solo funciona con SDXL.`);
	}

	const conFp16 = (c: string) => archivos.some((a) => a.startsWith(`${c}/`) && /\.fp16[.-]/.test(a));
	return { modelo: info.id || modelo, variante: COMPONENTES.every(conFp16) ? 'fp16' : null };
}
