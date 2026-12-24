import { sqliteTable, integer, text, real, index } from 'drizzle-orm/sqlite-core';

// Bitácoras de la app. Antes vivían en un MariaDB de Opalstack detrás del Space fastapi-mariadb;
// la cuenta se cerró en 2026 y ese historial se perdió. La app solo escribe aquí: los usuarios,
// créditos y cuotas siguen en Firestore.

const creado = () =>
	integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date());

// Una fila por imagen generada (o por error de generación: prompt = "error: ...").
export const creacion = sqliteTable(
	'creacion',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uid: text('uid').notNull(),
		displayName: text('display_name'),
		pais: text('pais'),
		correo: text('correo'),
		usos: integer('usos'),
		ritmo: real('ritmo'),
		prompt: text('prompt'),
		promptType: text('prompt_type'),
		promptEval: text('prompt_eval'),
		// Los personajes con nombre propio que nombró el clasificador, separados por comas ("Goku, Vegeta").
		// null = ninguno, o no se le preguntó cuáles (bandera avisos.clasificar_personajes apagada, o fila de antes).
		personajes: text('personajes'),
		estilo: text('estilo'),
		estiloAgregado: text('estilo_agregado'),
		calificacion: integer('calificacion'),
		proveedor: text('proveedor'),
		seed: integer('seed'),
		// Cómo se mejoró el prompt antes de crear (banderas «Mejorar el prompt con…»; valores en
		// $lib/mejora.js). null = fila de antes de que se anotara. prompt_mejorado: el texto que dio
		// OpenAI y con el que se creó la imagen; `prompt` sigue siendo lo que escribió la persona.
		mejora: text('mejora'),
		promptMejorado: text('prompt_mejorado'),
		createdAt: creado()
	},
	(t) => [index('creacion_uid').on(t.uid), index('creacion_created_at').on(t.createdAt)]
);

// Foto del usuario cuando rebasa un umbral y se le muestra la oferta de compra. Una fila por usuario
// (se actualiza si vuelve a pasar). `usuario` es el id de su documento en Firestore (timestamp-correo).
export const actionCall = sqliteTable('action_call', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	usuario: text('usuario').notNull().unique(),
	uid: text('uid').notNull(),
	displayName: text('display_name'),
	email: text('email'),
	actionCall: integer('action_call', { mode: 'boolean' }),
	triggerAction: text('trigger_action'),
	countryHeader: text('country_header'),
	countryIp: text('country_ip'),
	creditos: integer('creditos'),
	estaHora: integer('esta_hora'),
	explicitCounter: integer('explicit_counter'),
	fechaRegistro: text('fecha_registro'),
	gaClient: text('ga_client'),
	openUse: integer('open_use', { mode: 'boolean' }),
	ritmo: real('ritmo'),
	streak: integer('streak'),
	ultimaGeneracionHora: text('ultima_generacion_hora'),
	ultimoUso: text('ultimo_uso'),
	usos: integer('usos'),
	createdAt: creado(),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// Embudo de compra: click_buy, cancel_buy.
export const funelCompra = sqliteTable(
	'funel_compra',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uid: text('uid').notNull(),
		usuario: text('usuario').notNull(),
		mail: text('mail'),
		accion: text('accion').notNull(),
		createdAt: creado()
	},
	(t) => [index('funel_uid').on(t.uid), index('funel_accion').on(t.accion)]
);

// Una fila por cada llamada a un Space hecha con el token de una cuenta de Hugging Face (la anota el
// servidor en /api/generar y /api/faceid, no la página). resultado: ok | cuota | error.
// `segundos` es lo que tardó la llamada completa, cola incluida; no es el tiempo de GPU que cobra HF.
export const usoToken = sqliteTable(
	'uso_token',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		proveedor: text('proveedor').notNull(),
		tarea: text('tarea').notNull(),
		resultado: text('resultado').notNull(),
		uid: text('uid'),
		segundos: real('segundos'),
		createdAt: creado()
	},
	(t) => [index('uso_token_proveedor').on(t.proveedor), index('uso_token_created_at').on(t.createdAt)]
);

// Lo que gasta quien usa la app sin cuenta (sesión anónima de Firebase): una fila por cada imagen
// gratis y por cada consulta a OpenAI que la acompaña (tarea: generar | clasificar | estilos).
// `ip` es la conexión (IPv6: su /64) y `dia` la fecha en la Ciudad de México (AAAA-MM-DD), que es
// cuando se reinician los topes diarios. estado: pendiente (la imagen se está generando) | ok |
// cuota | error; solo cuentan ok y las pendientes recientes. Ver src/lib/server/gratis.ts.
export const usoGratis = sqliteTable(
	'uso_gratis',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uid: text('uid').notNull(),
		ip: text('ip').notNull(),
		tarea: text('tarea').notNull(),
		estado: text('estado').notNull(),
		dia: text('dia').notNull(),
		createdAt: creado()
	},
	(t) => [index('uso_gratis_uid').on(t.uid), index('uso_gratis_dia_ip').on(t.dia, t.ip)]
);

// Ajustes que se cambian desde /admin y que no deben vivir en Firestore, donde la página (y con ella
// cualquiera con sesión) puede escribir. Uno por clave; el valor va como texto.
export const ajuste = sqliteTable('ajuste', {
	clave: text('clave').primaryKey(),
	valor: text('valor').notNull(),
	// Correo del administrador que lo guardó por última vez.
	quien: text('quien'),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// Historial de las banderas: una fila cada vez que una cambia de valor (o la primera vez que se le ve
// uno). Sirve para saber, después, qué banderas estaban prendidas en cualquier fecha.
// `clave` es documento.campo (avisos.refinar_prompt) o servidor.campo; `valor` va como JSON.
export const banderaCambio = sqliteTable(
	'bandera_cambio',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		clave: text('clave').notNull(),
		valor: text('valor').notNull(),
		quien: text('quien'),
		createdAt: creado()
	},
	(t) => [index('bandera_cambio_clave').on(t.clave)]
);

// Momentos del embudo de compra con la foto completa de ese instante (JSON en `datos`): las banderas,
// los contadores del usuario, el precio mostrado y el contexto (idioma, pantalla, de dónde llegó).
// tipo: oferta (se le mostró) | click_buy | cancel_buy. A diferencia de action_call, no se pisa: una
// fila por cada vez.
export const momento = sqliteTable(
	'momento',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uid: text('uid').notNull(),
		tipo: text('tipo').notNull(),
		datos: text('datos').notNull(),
		createdAt: creado()
	},
	(t) => [index('momento_uid').on(t.uid), index('momento_tipo').on(t.tipo)]
);
