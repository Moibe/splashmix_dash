import { json } from '@sveltejs/kit';
import { proveedores } from '$lib/proveedores';
import { resumen, usoPorCuenta } from '$lib/server/admin';
import { tokensHf } from '$lib/server/config';
import { cuentaDe } from '$lib/server/cuentasHf';
import { db } from '$lib/server/db';
import { exigirAdmin } from '$lib/server/sesion';

const USO_VACIO = {
	ok24h: 0,
	ok7d: 0,
	okTotal: 0,
	faceidTotal: 0,
	sinCuota24h: 0,
	errores24h: 0,
	duracionMedia: null,
	ultimoUso: null
};

// Una fila por cuenta de Hugging Face: si tiene token (solo sus últimos 4 caracteres, como los enseña
// la página de tokens de HF), de qué usuario es, si sigue vivo y cuántas veces se ha usado.
// Trae también los números de la cabecera del admin, porque esta es la pestaña con la que abre.
export async function GET({ request }) {
	await exigirAdmin(request);
	const tokens = tokensHf();
	const uso = usoPorCuenta(db);
	const usoDe = new Map(uso.cuentas.map(({ proveedor, ...resto }) => [proveedor, resto]));

	// Orden: el de rotación, luego "costo", luego cualquier otra cuenta con token o con usos anotados.
	const nombres = [...new Set([...proveedores, 'costo', ...Object.keys(tokens).sort(), ...[...usoDe.keys()].sort()])];
	const enRotacion = proveedores.filter((p) => tokens[p]);

	const cuentas = await Promise.all(
		nombres.map(async (nombre) => {
			const token = tokens[nombre];
			return {
				nombre,
				// Lugar en la rotación (1 = la primera que se usa); null si no rota. "costo" es el respaldo.
				turno: enRotacion.includes(nombre) ? enRotacion.indexOf(nombre) + 1 : null,
				respaldo: nombre === 'costo',
				tieneToken: Boolean(token),
				sufijo: token ? token.slice(-4) : null,
				hf: token ? await cuentaDe(token) : null,
				uso: usoDe.get(nombre) ?? USO_VACIO
			};
		})
	);
	return json({ desde: uso.desde, cuentas, resumen: resumen(db) });
}
