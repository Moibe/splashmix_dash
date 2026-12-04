import { error, json } from '@sveltejs/kit';
import { POR_PAGINA, esTabla, listar, resumen } from '$lib/server/admin';
import { db } from '$lib/server/db';
import { exigirAdmin } from '$lib/server/sesion';

// ?tabla=creacion|action_call|funel_compra&pagina=1&q=texto → una página de la bitácora y el resumen.
export async function GET({ request, url }) {
	await exigirAdmin(request);
	const tabla = url.searchParams.get('tabla') || 'creacion';
	if (!esTabla(tabla)) error(400, { message: 'Tabla desconocida', motivo: 'formato' });
	const pagina = Number(url.searchParams.get('pagina')) || 1;
	const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
	return json({ tabla, pagina, porPagina: POR_PAGINA, ...listar(db, tabla, pagina, q), resumen: resumen(db) });
}
