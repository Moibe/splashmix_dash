import { json } from '@sveltejs/kit';
import { proveedores } from '$lib/proveedores';
import { resumen, usoPorCuenta } from '$lib/server/admin';
import { tokensHf } from '$lib/server/config';
import { cuentaDe } from '$lib/server/cuentasHf';
import { db } from '$lib/server/db';
import { leerCuotaReal, minimoPara } from '$lib/server/freno';
import { APARTA } from '$lib/server/imagenes';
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
// la página de tokens de HF), de qué usuario es, si sigue vivo, cuántas veces se ha usado y, de las que
// rotan, cuánta cuota de GPU le queda según Hugging Face.
// Trae también los números de la cabecera del admin, porque esta es la pestaña con la que abre.
export async function GET({ request }) {
	await exigirAdmin(request);
	const tokens = tokensHf();
	const uso = usoPorCuenta(db);
	const usoDe = new Map(uso.cuentas.map(({ proveedor, ...resto }) => [proveedor, resto]));

	// Orden: el de rotación y luego cualquier otra cuenta con token o con usos anotados ("costo", por ejemplo:
	// era el respaldo de pago y desde el 2026-12-16 no se usa).
	const nombres = [...new Set([...proveedores, ...Object.keys(tokens).sort(), ...[...usoDe.keys()].sort()])];
	const enRotacion = proveedores.filter((p) => tokens[p]);

	const cuentas = await Promise.all(
		nombres.map(async (nombre) => {
			const token = tokens[nombre];
			// Lugar en la rotación (1 = la primera que se usa); null si no rota.
			const turno = enRotacion.indexOf(nombre) + 1 || null;
			const [hf, lectura] = await Promise.all([token ? cuentaDe(token) : null, turno ? leerCuotaReal(token) : null]);
			return {
				nombre,
				turno,
				tieneToken: Boolean(token),
				sufijo: token ? token.slice(-4) : null,
				hf,
				// `minimo`: lo menos que debe quedarle para que el freno la deje usar en algo (Face ID es lo que menos aparta).
				cuota: lectura && { estado: lectura.estado, ...lectura.cuota, minimo: minimoPara(APARTA.instantid, hf?.pro !== false) },
				uso: usoDe.get(nombre) ?? USO_VACIO
			};
		})
	);
	return json({ desde: uso.desde, cuentas, resumen: resumen(db) });
}
