import { redirect, type Handle, type ServerInit } from '@sveltejs/kit';
import { building, dev } from '$app/environment';
import { mantenerDespiertos } from '$lib/server/serviciosPago';

// Al arrancar el servidor. Ni al construir ni en `npm run dev`, donde no hace falta.
export const init: ServerInit = () => {
	if (!building && !dev) mantenerDespiertos();
};

// La app es una página más /admin. Antes nginx contestaba cualquier ruta con index.html; ahora cualquier
// otra ruta que no sea /api se manda a la raíz conservando la query (?payment=..., ?session_id=...).
// Los archivos de static/ y _app/ los sirve adapter-node antes de llegar aquí.
export const handle: Handle = async ({ event, resolve }) => {
	const { pathname, search } = event.url;
	if (pathname !== '/' && pathname !== '/admin' && !pathname.startsWith('/api/')) {
		redirect(308, `/${search}`);
	}
	const respuesta = await resolve(event);
	// /admin y /api no deben salir en buscadores. La etiqueta noindex de /admin se pone ya en el
	// navegador (la página no se arma en el servidor), así que aquí va también como cabecera.
	if (pathname !== '/') respuesta.headers.set('X-Robots-Tag', 'noindex, nofollow');
	return respuesta;
};
