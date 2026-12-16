// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		interface Error {
			motivo?: string;
			// La cuenta de Hugging Face con la que falló un Space (errorDeSpace en rutas.ts).
			proveedor?: string;
		}
	}
}

export {};
