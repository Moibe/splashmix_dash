import { redirect, type Handle } from '@sveltejs/kit';

// La app es una página más /admin. Antes nginx contestaba cualquier ruta con index.html; ahora cualquier
// otra ruta que no sea /api se manda a la raíz conservando la query (?payment=..., ?session_id=...).
// Los archivos de static/ y _app/ los sirve adapter-node antes de llegar aquí.
export const handle: Handle = async ({ event, resolve }) => {
	const { pathname, search } = event.url;
	if (pathname !== '/' && pathname !== '/admin' && !pathname.startsWith('/api/')) {
		redirect(308, `/${search}`);
	}
	return resolve(event);
};
