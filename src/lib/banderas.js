// Banderas del sitio: interruptores que viven en Firestore (colección `configuraciones` del
// proyecto principal de Firebase) y se cambian desde /admin → «Banderas».
// Cada una dice en qué documento y campo vive, qué hace y qué vale mientras nadie la fije.
// Las que llevan `origen: 'servidor'` no viven en Firestore sino en la SQLite del servidor, y se leen
// y guardan por su `ruta` de /api: son las que nadie más que un administrador debe poder cambiar.
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore'
import { db } from './firebase'
import { getJSON, postJSON } from './api'

const COLECCION = 'configuraciones'
// Si Firestore no contesta en este tiempo, la lectura o el guardado se dan por fallidos.
const ESPERA_MS = 15000

export const GRUPOS = [
  {
    id: 'cobro',
    titulo: 'Cobro',
    nota: 'Se lee al abrir la página: el cambio aplica a quien la abra o la recargue.'
  },
  {
    id: 'gratis',
    titulo: 'Imágenes gratis sin cuenta',
    nota: 'Quien llega sin iniciar sesión puede crear algunas imágenes antes de tener que entrar con Google: las suyas, que no se renuevan, sin pasar de las que le tocan al día a su conexión. Además hay un tope para todos juntos: al llegar a él, nadie más sin cuenta genera hasta la medianoche (hora de la Ciudad de México). Cuando no le quedan, la página le invita a entrar. Estos ajustes viven en el servidor y no en Firestore, para que solo los cambie un administrador. El cambio aplica desde la siguiente imagen.'
  },
  {
    id: 'oferta',
    titulo: 'Oferta de compra',
    nota: 'Los umbrales que disparan la oferta: después de cada imagen se comparan con los contadores del usuario y, con que alcance uno, queda marcado (action_call) y la página le muestra la oferta en vez de generar. Se leen en cada imagen: el cambio aplica desde la siguiente. Subir un umbral no desmarca a quien ya quedó marcado.'
  },
  {
    id: 'imagen',
    titulo: 'Imagen',
    nota: 'Cómo se crean las imágenes de la pestaña «Imagen». Cambia al momento, también en las páginas que ya están abiertas.'
  },
  {
    id: 'clasificador',
    titulo: 'Clasificador del prompt',
    nota: 'Lo que se le pregunta a OpenAI sobre cada prompt de la pestaña «Imagen» y queda anotado en /admin → «Generaciones». No cambia la imagen. Cambia al momento, también en las páginas que ya están abiertas.'
  },
  {
    id: 'secciones',
    titulo: 'Secciones',
    nota: 'Partes de la página que se pueden mostrar u ocultar. Cambian al momento, también en las páginas que ya están abiertas.'
  },
  {
    id: 'faceid_pruebas',
    titulo: 'Pruebas de laboratorio de Face ID',
    nota: 'Solo las ven los administradores, en la pestaña «Face ID» (que se prende arriba, en «Secciones»): junto a la imagen de siempre sale la misma petición hecha con cada modelo que esté prendido aquí, para compararlos. Van en el orden en que salen los recuadros en la página. La última, «dos caras», agrega un recuadro para subir la foto de una segunda persona y otro, «InstantID · dos caras», con el resultado. Cada imagen de más gasta GPU de la cuenta de Hugging Face, o dinero de fal.ai en la que lo dice. Cambian al momento, también en las páginas que ya están abiertas.'
  },
  {
    id: 'avisos',
    titulo: 'Avisos',
    nota: 'Los mensajes que salen arriba de la página mientras se usa. Cambian al momento, también en las páginas que ya están abiertas. Los avisos de error (pago, imagen no válida, prompt vacío…) no son banderas: salen siempre.'
  },
  {
    id: 'consola',
    titulo: 'Consola del navegador',
    nota: 'Cambian al momento, también en las páginas que ya están abiertas.'
  }
]

export const BANDERAS = [
  {
    grupo: 'cobro',
    documento: 'stripe',
    campo: 'amb_stripe',
    tipo: 'opcion',
    opciones: [
      { valor: 'prod', etiqueta: 'Producción' },
      { valor: 'dev', etiqueta: 'Pruebas', marca: 'en pruebas' }
    ],
    porOmision: 'prod',
    titulo: 'Ambiente de cobro (Stripe)',
    descripcion: 'A qué Stripe Kraken lleva el botón de comprar. En «Pruebas» nadie paga de verdad.',
    // Antes de cambiarla se pide confirmación con este texto, según la opción a la que va.
    confirmar: {
      dev: 'El botón de comprar llevará al Stripe de pruebas: nadie pagará de verdad hasta que la regreses a «Producción». Aplica a quien abra o recargue la página.',
      prod: 'El botón de comprar volverá a cobrar de verdad. Aplica a quien abra o recargue la página.'
    }
  },
  {
    grupo: 'gratis',
    origen: 'servidor',
    ruta: '/admin/gratis',
    campo: 'por_visitante',
    tipo: 'numero',
    minimo: 0,
    maximo: 100,
    porOmision: 3,
    titulo: 'Por visitante, de por vida',
    descripcion: 'Cuántas imágenes gratis puede crear cada visitante sin cuenta, en total: no se renuevan. Cuentan las que ya creó, así que al subirlo, quien ya había usado las suyas vuelve a tener. En 0 no hay imágenes gratis: para crear, la página pide entrar con Google.',
    // Lo que contesta /api/admin/gratis (al leer y al guardar), como lo usa el panel.
    desdeServidor: (r) => ({
      valor: r.porVisitante,
      fijada: r.porVisitanteFijado,
      detalle:
        `Además, cada conexión crea como mucho ${r.porIpAlDia} al día` +
        (r.porVisitante > r.porIpAlDia ? `: con ${r.porVisitante}, el visitante usa las demás otro día.` : '.')
    })
  },
  {
    grupo: 'gratis',
    origen: 'servidor',
    ruta: '/admin/gratis',
    campo: 'tope_diario',
    tipo: 'numero',
    minimo: 0,
    maximo: 10000,
    porOmision: 100,
    titulo: 'Tope diario, para todos juntos',
    descripcion: 'Cuántas imágenes gratis se pueden crear al día entre todos los que no tienen cuenta. En 0 no hay imágenes gratis: para crear, la página pide entrar con Google.',
    desdeServidor: (r) => ({
      valor: r.hoy.tope,
      fijada: r.hoy.fijado,
      detalle: `Hoy van ${r.hoy.imagenes} de ${r.hoy.tope} imágenes gratis, de ${r.hoy.conexiones} ${r.hoy.conexiones === 1 ? 'conexión' : 'conexiones distintas'}.`
    })
  },
  {
    grupo: 'gratis',
    origen: 'servidor',
    ruta: '/admin/gratis',
    campo: 'reto',
    porOmision: true,
    titulo: 'Verificación anti-robots (Turnstile)',
    descripcion: 'Antes de su primera imagen gratis, el navegador del visitante pasa la verificación de Cloudflare, una sola vez. Casi siempre pasa sin que la persona vea ni haga nada; solo si Cloudflare duda le pide marcar una casilla. A quien entra con Google no le toca. Si Cloudflare no contesta, se le deja pasar y quedan los topes de arriba.',
    desdeServidor: (r) => ({
      valor: r.reto.encendido,
      fijada: r.reto.fijado,
      detalle: detalleReto(r.reto)
    })
  },
  {
    grupo: 'gratis',
    origen: 'servidor',
    ruta: '/admin/gratis',
    campo: 'reiniciar_conexion',
    // No es un ajuste sino una acción: un botón que la manda al servidor.
    tipo: 'accion',
    etiqueta: 'Reiniciar',
    porOmision: false,
    titulo: 'Reiniciar mi conexión (para pruebas)',
    descripcion: 'Lo que se haya creado sin cuenta desde la conexión con la que estás viendo este panel deja de contar: para la conexión, para el visitante que lo creó y para el tope del día. Sirve para volver a probar como visitante nuevo desde esta misma red. Después recarga la página donde pruebas.',
    desdeServidor: (r) => ({
      valor: false,
      fijada: true,
      detalle: `Desde esta conexión van hoy ${r.miConexion.imagenes} de ${r.porIpAlDia} imágenes gratis.`
    })
  },
  {
    grupo: 'oferta',
    documento: 'oferta',
    campo: 'ritmo',
    tipo: 'numero',
    decimales: true,
    porOmision: 10,
    titulo: 'Ritmo',
    descripcion: 'Imágenes por día, en promedio desde que se registró. La oferta sale al llegar a este número.'
  },
  {
    grupo: 'oferta',
    documento: 'oferta',
    campo: 'streak',
    tipo: 'numero',
    porOmision: 5,
    titulo: 'Racha',
    descripcion: 'La racha mide constancia: cuántos días seguidos lleva una persona creando imágenes. La idea es ofrecerle la compra a quien ya tiene la costumbre de usar Splashmix, aunque haga pocas al día. La oferta sale al llegar a este número.',
    detalle: 'Sube 1 con la primera imagen de cada día, aunque ese día haga muchas; si pasa un día sin crear, vuelve a 1. El día cambia a la medianoche de cada persona. Cuentan las imágenes hechas con cuenta, también las de Face ID. No la pongas en 1: la oferta les saldría a todos después de su primera imagen.'
  },
  {
    grupo: 'oferta',
    documento: 'oferta',
    campo: 'explicit',
    tipo: 'numero',
    porOmision: 6,
    titulo: 'Prompts explícitos',
    descripcion: 'Cuántos prompts explícitos lleva (explicit_counter).'
  },
  {
    grupo: 'oferta',
    documento: 'oferta',
    campo: 'esta_hora',
    tipo: 'numero',
    porOmision: 10,
    titulo: 'Imágenes en una hora',
    descripcion: 'Cuántas imágenes lleva en la última hora (esta_hora).'
  },
  {
    grupo: 'imagen',
    // Vive en el documento de los avisos: es el que la página escucha en vivo.
    documento: 'avisos',
    campo: 'refinar_openai',
    tipo: 'opcion',
    opciones: [
      { valor: 'no', etiqueta: 'Apagado' },
      { valor: 'admins', etiqueta: 'Solo administradores', marca: 'probando' },
      { valor: 'todos', etiqueta: 'Todos', marca: 'para todos' }
    ],
    porOmision: 'no',
    titulo: 'Mejorar el prompt con OpenAI',
    descripcion: 'Antes de crear la imagen, el servidor le pide a OpenAI que reescriba el prompt con más detalle visual (luz, materiales, encuadre, ambiente) cuidando lo que se pidió. El resultado va en inglés, con los textos de la imagen en el idioma original. Cuesta una fracción de centavo de dólar por imagen (la misma clave de OpenAI que clasifica los prompts) y la imagen tarda unos segundos más. Si OpenAI falla o tarda de más, se crea con el texto original. Un administrador ve bajo su imagen cómo quedó el prompt, o el aviso de que no se pudo mejorar. «Solo administradores» sirve para probarlo antes de prenderlo para todos.',
    detalle: 'Face ID no cambia. La bitácora guarda el prompt que escribió la persona y, aparte, cómo se mejoró y el texto mejorado (/admin → «Generaciones», columna «Mejora»). Si también está prendida «Mejorar el prompt con FLUX.2», manda esta: FLUX.2 solo lo reescribe cuando OpenAI no pudo. Con «Comparar con FLUX.3» prendida, todos los modelos reciben el prompt ya mejorado. A quien le aplica esta bandera no se le traduce aparte con «Traducir el prompt al inglés»: aquí el prompt ya sale en inglés.',
    // Solo pide confirmación al prenderla para todos.
    confirmar: {
      todos: 'Todas las imágenes de «Imagen», también las gratis sin cuenta, se crearán con el prompt reescrito por OpenAI, y cada una hará una consulta más a OpenAI. Cambia al momento, también en las páginas que ya están abiertas.'
    }
  },
  {
    grupo: 'imagen',
    // Vive en el documento de los avisos: es el que la página escucha en vivo.
    documento: 'avisos',
    campo: 'traducir_prompt',
    tipo: 'opcion',
    opciones: [
      { valor: 'no', etiqueta: 'Apagado' },
      { valor: 'admins', etiqueta: 'Solo administradores', marca: 'probando' },
      { valor: 'todos', etiqueta: 'Todos', marca: 'para todos' }
    ],
    porOmision: 'no',
    titulo: 'Traducir el prompt al inglés',
    descripcion: 'Antes de crear la imagen, el servidor le pide a OpenAI que pase el prompt al inglés, sin agregarle ni quitarle nada: los modelos de imagen suelen entender mejor el inglés. Los textos que deben leerse en la imagen (letreros, frases) se quedan en su idioma, y un prompt que ya está en inglés no cambia. Cuesta una fracción de centavo de dólar por imagen (la misma clave de OpenAI que clasifica los prompts) y la imagen tarda un poco más. Si OpenAI falla o tarda de más, se crea con el texto original. Un administrador ve bajo su imagen cómo quedó. «Solo administradores» sirve para probarlo antes de prenderlo para todos.',
    detalle: 'Face ID no cambia. A quien le aplica «Mejorar el prompt con OpenAI» no se le traduce aparte, porque ese mejorador ya entrega el prompt en inglés: nunca se hacen las dos consultas para una imagen. La bitácora guarda el prompt que escribió la persona y, aparte, que se tradujo y el texto en inglés (/admin → «Generaciones», columna «Mejora»). Con «Comparar con FLUX.3» prendida, todos los modelos reciben el prompt traducido.',
    // Solo pide confirmación al prenderla para todos.
    confirmar: {
      todos: 'Todas las imágenes de «Imagen», también las gratis sin cuenta, se crearán con el prompt traducido al inglés por OpenAI, y cada una hará una consulta más a OpenAI. Cambia al momento, también en las páginas que ya están abiertas.'
    }
  },
  {
    grupo: 'imagen',
    // Vive en el documento de los avisos: es el que la página escucha en vivo.
    documento: 'avisos',
    campo: 'refinar_prompt',
    tipo: 'opcion',
    opciones: [
      { valor: 'no', etiqueta: 'Apagado' },
      { valor: 'admins', etiqueta: 'Solo administradores', marca: 'probando' },
      { valor: 'todos', etiqueta: 'Todos', marca: 'para todos' }
    ],
    porOmision: 'no',
    titulo: 'Mejorar el prompt con FLUX.2',
    descripcion: 'Antes de crear la imagen, FLUX.2 reescribe el prompt con más detalle visual (luz, materiales, encuadre, ambiente) cuidando lo que se pidió. Es el reescritor que trae su propio Space («prompt upsampling»): no gasta cuota de Hugging Face ni dinero, pero la imagen tarda un poco más. No dice cómo quedó el prompt y, si su reescritor falla, crea con el texto original sin avisar. Al 22 de diciembre de 2026 no cambia nada: el modelo que su Space usa para reescribir dejó de estar disponible en Hugging Face. Se deja por si vuelve.',
    detalle: 'Face ID no cambia. Si también está prendida «Mejorar el prompt con OpenAI», manda aquella. Con «Comparar con FLUX.3» prendida, la imagen de FLUX.2 de un administrador sigue el modo de esa comparación («Tu prompt tal cual» o «Los dos lo reescriben»), para que las dos imágenes reciban lo mismo.',
    // Solo pide confirmación al prenderla para todos.
    confirmar: {
      todos: 'Todas las imágenes de «Imagen», también las gratis sin cuenta, se crearán con el prompt reescrito por FLUX.2. Cambia al momento, también en las páginas que ya están abiertas.'
    }
  },
  {
    grupo: 'imagen',
    // Vive en el documento de los avisos: es el que la página escucha en vivo.
    documento: 'avisos',
    campo: 'famosos_faceid',
    tipo: 'opcion',
    opciones: [
      { valor: 'no', etiqueta: 'Apagada' },
      { valor: 'escena', etiqueta: 'Con la escena de FLUX.2', marca: 'probando' },
      { valor: 'foto', etiqueta: 'Con la pose de su foto', marca: 'probando' }
    ],
    porOmision: 'escena',
    titulo: 'Famosos con Face ID (prueba, solo administradores)',
    descripcion: 'Cuando el prompt de un administrador pide a uno o a varios famosos, junto a la imagen de FLUX.2 sale otra hecha con InstantID y la cara de la foto que da famouset. «Con la escena de FLUX.2» copia la composición de esa imagen y le pone la cara del famoso (si ahí no se ve una cara, usa la pose de su foto). «Con la pose de su foto» copia la de la foto: la cara suele quedar más grande y más parecida, pero la escena se apega menos al prompt. Con dos famosos la hace el InstantID de dos caras y siempre copia la escena, así que en la imagen de FLUX.2 tienen que verse las dos caras. Con tres o más van solo las dos primeras personas: las demás se quitan del prompt, y no salen en ninguna de las dos imágenes. Nadie más lo ve: los demás siguen con una sola imagen de FLUX.2.',
    detalle: 'Gasta un crédito, como siempre, pero la cuenta de Hugging Face pone GPU para las dos imágenes. No se hace si FLUX.2 no dio imagen, con contenido explícito ni si alguna de las dos primeras personas es un personaje dibujado (de ellos famouset da la foto de quien les pone la voz) o no tiene foto. «Denzel Washington como Iron Man» cuenta como una persona: la cara es la de Denzel. Si el filtro de FLUX.2 bloquea la imagen, la página muestra el texto que recibió. No necesita la pestaña «Face ID».'
  },
  {
    grupo: 'imagen',
    // Vive en el documento de los avisos: es el que la página escucha en vivo.
    documento: 'avisos',
    campo: 'famosos_sin_nombre',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Famosos: quitar su nombre del prompt (prueba, solo administradores)',
    descripcion: 'Antes de crear, OpenAI ve la foto que da famouset y cambia el nombre del famoso por una descripción corta: «Belinda tocando guitarra» pasa a ser «Mujer joven de cabello largo castaño, tocando guitarra». Ese prompt, ya en inglés, es el que reciben FLUX.2 e InstantID; el parecido lo pone la foto. La página muestra cómo quedó. Con dos famosos dice además quién va a la izquierda y quién a la derecha, y cuando FLUX.2 los pone al revés las caras se intercambian solas. Con tres o más, además, saca del prompt a los que ya no caben. Apagada, los dos modelos reciben los nombres, y con tres o más no se hace la de InstantID. Solo cuenta si «Famosos con Face ID» está prendida.',
    detalle: 'Con esto prendido, las imágenes de un administrador esperan primero al clasificador y, si piden a un famoso, también a la foto y a la descripción: son unos segundos más. A esas no se les aplica «Mejorar el prompt con OpenAI» ni «Traducir el prompt al inglés». Si el nombre no se puede quitar, o tarda demasiado, las dos salen con él y la página lo dice. Como sin el nombre FLUX.2 ya no sabe que es una persona real, aquí se revisa antes: en una escena sexual, humillante, sangrienta o que parezca un delito no se usa su cara; con dos, tampoco en un momento íntimo entre ellos (un beso en la boca, por ejemplo).'
  },
  {
    grupo: 'imagen',
    // Vive en el documento de los avisos: es el que la página escucha en vivo.
    documento: 'avisos',
    campo: 'instantid_estilo',
    tipo: 'opcion',
    opciones: [
      { valor: 'libre', etiqueta: 'Libre' },
      { valor: 'mitad', etiqueta: '50 y 50' },
      { valor: 'con_estilo', etiqueta: 'Con estilo' }
    ],
    porOmision: 'con_estilo',
    titulo: 'InstantID: con estilo o libre',
    descripcion: 'El estilo de las imágenes que hace InstantID. «Con estilo»: todas llevan uno, y se turnan al azar manga, óleo (oil painting) y anime: salen los tres antes de que se repita uno, cada vuelta en otro orden. «50 y 50»: en cada imagen se sortea si lleva uno de los que faltan o si sale libre. «Libre»: salen como diga el prompt, sin agregarle nada. Aplica a la imagen del famoso (que por ahora solo ven los administradores) y, si se prende la pestaña «Face ID», a las de InstantID de esa pestaña, para todos.',
    detalle: 'A lo que recibe InstantID se le agrega una indicación en inglés, con lo que debe evitar. Va aunque el prompt ya pida otro estilo, y entonces se mezclan: para usar solo el del prompt, elige «Libre». Cada navegador lleva sus turnos, y una imagen que no sale no gasta el suyo. Las imágenes de FLUX y PuLID no cambian, y Caravaggio tampoco: sigue solo en las de FLUX. Cuando en Face ID se comparan varios InstantID, todos llevan el mismo. A un administrador se le dice junto a la imagen cuál lleva (se quita con «Aviso del estilo automático»).'
  },
  {
    grupo: 'clasificador',
    // Vive en el documento de los avisos: es el que la página escucha en vivo.
    documento: 'avisos',
    campo: 'clasificar_personajes',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Guardar cuál personaje aparece',
    descripcion: 'El clasificador ya dice si el prompt pide un personaje con nombre propio (ficticio, o una persona real famosa). Con esto prendido dice además cuál, y queda en /admin → «Generaciones», columna «Personajes»; si son varios van todos, separados por comas. No es una consulta más a OpenAI: es la misma, con un dato más en la respuesta.',
    detalle: 'Cambia lo que se le pide al clasificador, así que conviene verlo antes en /admin → «Probador». Apagada, el clasificador trabaja como siempre y la columna queda vacía. El contador de personajes del usuario no cambia: suma 1 por imagen con personaje, sean uno o varios. Face ID no usa el clasificador.',
    // Solo pide confirmación al prenderla.
    confirmar: {
      true: 'Al clasificador se le pedirá además el nombre de cada personaje, en todas las imágenes de «Imagen». Es la misma consulta a OpenAI con una pregunta más, y puede cambiar un poco cómo etiqueta: conviene haberlo visto antes en /admin → «Probador». Cambia al momento, también en las páginas que ya están abiertas.'
    }
  },
  {
    grupo: 'secciones',
    // Vive en el documento de los avisos: es el que la página escucha en vivo.
    documento: 'avisos',
    campo: 'faceid',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Pestaña «Face ID»',
    descripcion: 'Junto a «Imagen» sale la pestaña «Face ID»: con una foto de la cara, otra con la pose y el prompt, crea una imagen de esa persona en esa pose (InstantID). Pide entrar con Google y gasta un crédito por imagen, como las demás; si a la cuenta ya le toca la oferta de compra, se la enseña en vez de generar. Apagada, solo se ve «Imagen».'
  },
  {
    grupo: 'secciones',
    documento: 'avisos',
    // Esta y la siguiente se llamaban 'comparar_flux3' y 'comparar_flux3_pro' y estaban prendidas; con otro
    // nombre vuelven a empezar apagadas (2026-12-28: para probar solo los famosos con Face ID).
    campo: 'comparar_flux3_klein',
    tipo: 'opcion',
    opciones: [
      { valor: 'no', etiqueta: 'Apagada' },
      { valor: 'tal_cual', etiqueta: 'Tu prompt tal cual', marca: 'comparando' },
      { valor: 'reescrito', etiqueta: 'Los dos lo reescriben', marca: 'comparando' }
    ],
    porOmision: 'no',
    titulo: 'Comparar con FLUX.3 (solo administradores)',
    descripcion: 'En «Imagen», cada prompt de un administrador se genera a la vez con FLUX.2 [dev] y con FLUX.3 Image Klein, y las dos imágenes salen lado a lado, cada una con lo que tardó. Nadie más lo ve: los demás siguen con una sola imagen de FLUX.2. Gasta un crédito, como siempre, pero la cuenta de Hugging Face pone GPU para las dos.',
    detalle: 'El Space de FLUX.3 Klein siempre reescribe el prompt (más largo y en inglés), salvo que termine en una tabla de cajas. «Tu prompt tal cual»: a FLUX.3 se le agrega una caja que cubre el centro de la imagen con tu mismo texto, así recibe tu prompt sin reescribir; FLUX.2 lo recibe tal cual. «Los dos lo reescriben»: FLUX.3 con su reescritor y FLUX.2 con el suyo (prompt upsampling de su Space, que no dice cómo quedó).'
  },
  {
    grupo: 'secciones',
    documento: 'avisos',
    campo: 'comparar_flux3_image',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Comparar también con FLUX.3 Image (de pago)',
    descripcion: 'Con la comparación de arriba prendida, sale una tercera imagen: FLUX.3 Image, el modelo grande de FLUX.3, que no tiene pesos abiertos y solo se usa por API. La genera fal.ai con la llave FAL_KEY del .env del servidor y cuesta dinero de esa cuenta (unos 3 centavos de dólar por imagen con FLUX.3.1 a 1K), no cuota de Hugging Face. Sigue el modo de arriba: «Tu prompt tal cual» la pide sin expandir el prompt, «Los dos lo reescriben» con la expansión de fal.ai.'
  },
  {
    grupo: 'faceid_pruebas',
    documento: 'avisos',
    campo: 'faceid_pulid',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Face ID: comparar con PuLID-FLUX (solo administradores)',
    descripcion: 'En «Face ID», junto a la imagen de InstantID sale la misma petición hecha con PuLID para FLUX (yanze/PuLID-FLUX, sobre FLUX.1 Krea [dev]). PuLID solo toma la identidad de la foto de la cara: la foto de la pose no la usa. Nadie más lo ve; gasta un crédito, como siempre, pero la cuenta de Hugging Face pone GPU para cada imagen.'
  },
  {
    grupo: 'faceid_pruebas',
    documento: 'avisos',
    campo: 'faceid_realvis',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Face ID: comparar con InstantID + RealVisXL (solo administradores)',
    descripcion: 'En «Face ID», junto a la imagen de InstantID (modelo base YamerMIX) sale la misma petición con el mismo InstantID pero con RealVisXL V5.0 de modelo base: mismas fotos, mismo prompt, misma semilla y mismos ajustes, para ver solo el efecto del modelo base. Lo genera el Space Moibe/InstantID2-RealVis. Nadie más lo ve; gasta un crédito, como siempre, pero la cuenta de Hugging Face pone GPU para cada imagen.'
  },
  {
    grupo: 'faceid_pruebas',
    documento: 'avisos',
    campo: 'faceid_lab',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Face ID: comparar con el laboratorio de InstantID (solo administradores)',
    descripcion: 'En «Face ID» sale también la misma petición en cada casilla del laboratorio: el mismo InstantID con el modelo base que tenga cada una, todas en la misma vuelta, con las mismas fotos, el mismo prompt y la misma semilla. El modelo de cada casilla se cambia en la pestaña «Laboratorio». Nadie más lo ve; gasta un crédito, como siempre, pero la cuenta de Hugging Face pone GPU para cada imagen.'
  },
  {
    grupo: 'faceid_pruebas',
    documento: 'avisos',
    campo: 'faceid_flux2',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Face ID: comparar con FLUX.2 (solo administradores)',
    descripcion: 'En «Face ID», junto a la imagen de InstantID sale la misma petición hecha con FLUX.2 [dev], que recibe las dos fotos como imágenes de referencia y, después de tu prompt, la indicación «Use the face and identity of the person in image 1, in the pose of the person in image 2.». Nadie más lo ve; gasta un crédito, como siempre, pero la cuenta de Hugging Face pone GPU para cada imagen.'
  },
  {
    grupo: 'faceid_pruebas',
    documento: 'avisos',
    // Se llamaba 'faceid_klein' y estaba prendida; con otro nombre vuelve a empezar apagada (2026-12-16:
    // a 2K gasta como 3 imágenes y no mejoraba el parecido).
    campo: 'faceid_klein_2k',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Face ID: comparar con FLUX.3 Klein (solo administradores)',
    descripcion: 'En «Face ID», junto a la imagen de InstantID sale la misma petición hecha con FLUX.3 Klein, que recibe las dos fotos como imágenes de referencia y genera a 2K. Corre en un Space de Hugging Face (no cuesta en fal.ai), pero gasta cuota de GPU como unas 3 imágenes normales y mientras corre aparta unos 190 segundos de la cuenta. Nadie más lo ve.'
  },
  {
    grupo: 'faceid_pruebas',
    documento: 'avisos',
    campo: 'faceid_flux3_pro',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Face ID: comparar con FLUX.3 Image (de pago, solo administradores)',
    descripcion: 'En «Face ID», junto a la imagen de InstantID sale la misma petición hecha con FLUX.3 Image, el modelo grande de FLUX.3, que recibe las dos fotos y genera a 2K. Las fotos van a fal.ai, que la genera con la llave FAL_KEY del .env del servidor y cobra unos 6 centavos de dólar por imagen; no usa cuota de Hugging Face. Nadie más lo ve.'
  },
  {
    grupo: 'faceid_pruebas',
    documento: 'avisos',
    campo: 'faceid_dos_caras',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Face ID: dos caras (prueba, solo administradores)',
    descripcion: 'En «Face ID» sale un recuadro más, «Segunda cara», para subir la foto de otra persona (es opcional), y entre los resultados otro, «InstantID · dos caras»: el mismo InstantID de siempre, con YamerMIX, pero con un cambio en su código para poner a dos personas, cada una con su cara (vive en un Space aparte, Moibe/InstantID2-Duo). En la foto de pose deben verse dos caras: la persona de la primera foto queda donde está la de la izquierda y la segunda, donde está la de la derecha; si no se ven dos, su recuadro lo dice. Usa la cuota de GPU de Hugging Face, como otra imagen de InstantID. La imagen de siempre no cambia, y los demás recuadros (PuLID, los FLUX y los otros InstantID) siguen con la primera cara. Nadie más lo ve.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'bienvenida',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Ventana de bienvenida',
    descripcion: '«Hola 👋🏻 bienvenido a Splashmix»: la ventana que sale al abrir la página, una vez por visita, con el botón de comenzar (o el de entrar con Google y el de probar sin cuenta). Apagada, se llega directo a la página.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'guia_iconos',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Guía de los íconos de la imagen',
    descripcion: 'La primera vez que alguien ve una imagen suya, dos pasos le señalan los íconos que trae encima: ⤢ para verla en grande y ⬇️ para descargarla, cada uno con su «OK, entendido». Después de los dos ya no le vuelve a salir en ese navegador. Apagada, no le sale a nadie.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'gratis_quedan',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso de imágenes gratis que quedan',
    descripcion: '«Puedes crear 3 imágenes gratis sin cuenta» / «Te quedan 2 imágenes gratis»: el recuadro bajo el botón de crear, para quien no ha entrado con Google. Apagado, las imágenes gratis siguen igual, solo que sin el conteo; la invitación a entrar con Google cuando se acaban sale siempre.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'idioma',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso del idioma al entrar',
    descripcion: '«🌍 Idioma: Español (MX)»: sale al iniciar sesión, cuando se elige el idioma según el país de la cuenta. Apagado, el idioma se elige igual, solo que sin aviso.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'analizando',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso «Analizando prompt…»',
    descripcion: 'Sale al pulsar «Crear imagen», mientras se revisa el prompt.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'clasificacion',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Aviso con el tipo de prompt',
    descripcion: 'Dice cómo se clasificó el prompt. Cuando la app corre local (npm run dev) sale siempre.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'estilos',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso de estilos detectados',
    descripcion: 'Dice qué estilos artísticos se encontraron en el prompt, o que no hubo.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'caravaggio',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso del estilo automático',
    descripcion: 'Si el prompt no trae estilo ni pide a un personaje famoso, la app sortea (50 y 50) si le agrega «al estilo Caravaggio», y avisa si se agregó o no. Solo va en las imágenes de FLUX: las de InstantID nunca lo llevan. A un administrador se lo dice además junto a la imagen, con el motivo, y también cuál estilo lleva la de InstantID («InstantID: con estilo o libre»). Apagarlo solo quita los avisos: los estilos siguen igual. La imagen espera a saberlo, normalmente uno o dos segundos; si OpenAI tarda más de 8, se crea sin agregarle nada.'
  },
  {
    grupo: 'consola',
    documento: 'verbose',
    campo: 'verbose-prod',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Mensajes en la consola del sitio',
    descripcion: 'Los mensajes de diagnóstico en la consola del navegador (F12) del sitio publicado. Los errores salen siempre.'
  },
  {
    grupo: 'consola',
    documento: 'verbose',
    campo: 'verbose-dev',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Mensajes en la consola en desarrollo',
    descripcion: 'Lo mismo, cuando la app corre local (npm run dev).'
  }
]

// Cómo va la verificación anti-robots, según lo que contesta /api/admin/gratis.
function detalleReto(reto) {
  if (!reto.llaves) {
    return 'No está funcionando: faltan TURNSTILE_SITE_KEY y TURNSTILE_SECRET_KEY en el .env del servidor. Mientras falten, nadie pasa por la verificación.'
  }
  if (!reto.encendido) return 'Apagada: los visitantes sin cuenta crean sin pasar por la verificación.'
  const { pasaron, sinRespuesta } = reto.hoy
  let texto = `Hoy la ${pasaron === 1 ? 'pasó 1 visitante' : `pasaron ${pasaron} visitantes`}`
  if (sinRespuesta > 0) {
    texto += ` y a ${sinRespuesta} se ${sinRespuesta === 1 ? 'le' : 'les'} dejó pasar porque Cloudflare no contestó`
  }
  return reto.problema ? `${texto}. Último tropiezo: ${reto.problema}.` : `${texto}.`
}

/**
 * Si `n` sirve como valor de una bandera numérica: entero salvo que acepte decimales, y mayor que cero
 * o, si la bandera trae `minimo` y `maximo`, dentro de ellos.
 */
export function numeroValido(bandera, n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return false
  if (!bandera.decimales && !Number.isInteger(n)) return false
  if (bandera.maximo !== undefined && n > bandera.maximo) return false
  return bandera.minimo === undefined ? n > 0 : n >= bandera.minimo
}

/** Qué número acepta una bandera numérica, para decirlo cuando se escribe otro. */
export function reglaNumero(bandera) {
  const tipo = bandera.decimales ? 'un número' : 'un número entero'
  if (bandera.minimo !== undefined && bandera.maximo !== undefined) {
    return `Escribe ${tipo} de ${bandera.minimo} a ${bandera.maximo.toLocaleString('es-MX')}.`
  }
  return `Escribe ${tipo} mayor que cero.`
}

/** Dónde vive una bandera, como se le enseña al administrador. */
export function dondeVive(bandera) {
  return bandera.origen === 'servidor'
    ? `servidor (SQLite) · ${bandera.campo}`
    : `configuraciones/${bandera.documento} · ${bandera.campo}`
}

// Lo que vale una bandera según lo guardado, igual que lo interpreta la app: un sí/no ausente toma
// su valor por omisión (cualquier otro valor cuenta como sí o no), y una opción que no está en la
// lista o un número que no sirve, también.
function interpretar(bandera, guardado) {
  if (bandera.tipo === 'numero') {
    const fijada = numeroValido(bandera, guardado)
    return { valor: fijada ? guardado : bandera.porOmision, fijada }
  }
  if (bandera.tipo === 'opcion') {
    const fijada = bandera.opciones.some((o) => o.valor === guardado)
    return { valor: fijada ? guardado : bandera.porOmision, fijada }
  }
  const fijada = guardado !== undefined && guardado !== null
  return { valor: fijada ? Boolean(guardado) : bandera.porOmision, fijada }
}

// Lo que la página escucha en vivo: el documento `avisos` (los avisos y la pestaña Face ID).
const AVISOS = BANDERAS.filter((b) => b.documento === 'avisos')

/** Los avisos como están mientras nadie los cambie (o si Firestore no se puede leer). */
export const AVISOS_POR_OMISION = Object.fromEntries(AVISOS.map((b) => [b.campo, b.porOmision]))

// Si Firestore no contesta en ESPERA_MS, la promesa se da por fallida con el motivo 'sin-respuesta'.
export function conLimite(promesa) {
  let reloj
  const limite = new Promise((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error('sin-respuesta')), ESPERA_MS)
  })
  return Promise.race([promesa, limite]).finally(() => clearTimeout(reloj))
}

/**
 * Lee todas las banderas: cada una con su `valor` y `fijada` (si alguien ya la guardó), o con
 * `errorLectura` si su documento no se pudo leer. Lanza solo si no se pudo leer ninguno.
 */
export async function leerBanderas() {
  const documentos = [...new Set(BANDERAS.filter((b) => b.documento).map((b) => b.documento))]
  const rutas = [...new Set(BANDERAS.filter((b) => b.origen === 'servidor').map((b) => b.ruta))]
  const [lecturas, respuestas] = await Promise.all([
    Promise.allSettled(documentos.map((d) => conLimite(getDoc(doc(db, COLECCION, d))))),
    Promise.allSettled(rutas.map((r) => conLimite(getJSON(r))))
  ])
  const todas = [...lecturas, ...respuestas]
  if (todas.every((l) => l.status === 'rejected')) throw todas[0].reason
  const porDocumento = Object.fromEntries(documentos.map((d, i) => [d, lecturas[i]]))
  const porRuta = Object.fromEntries(rutas.map((r, i) => [r, respuestas[i]]))
  return BANDERAS.map((b) => {
    const lectura = b.origen === 'servidor' ? porRuta[b.ruta] : porDocumento[b.documento]
    if (lectura.status === 'rejected') {
      return { ...b, valor: b.porOmision, fijada: false, errorLectura: motivoFallo(lectura.reason) }
    }
    if (b.origen === 'servidor') return { ...b, ...b.desdeServidor(lectura.value) }
    const snap = lectura.value
    return { ...b, ...interpretar(b, snap.exists() ? snap.data()[b.campo] : undefined) }
  })
}

/**
 * Guarda una bandera: en Firestore solo su campo (el resto del documento no se toca), o en el servidor
 * por su ruta. Lanza si no se acepta. Las del servidor devuelven cómo quedó todo lo de su ruta.
 */
export async function guardarBandera(bandera, valor) {
  if (bandera.origen === 'servidor') {
    return await conLimite(postJSON(bandera.ruta, { [bandera.campo]: valor }))
  }
  await conLimite(setDoc(doc(db, COLECCION, bandera.documento), { [bandera.campo]: valor }, { merge: true }))
}

const UMBRALES = BANDERAS.filter((b) => b.documento === 'oferta')

/**
 * Los umbrales de la oferta de compra, { ritmo, streak, explicit, esta_hora }. Lo que no esté fijado
 * (o todo, si Firestore no se puede leer) vale su valor por omisión: la oferta nunca se queda sin umbrales.
 */
export async function leerUmbralesOferta() {
  let datos = {}
  try {
    const snap = await conLimite(getDoc(doc(db, COLECCION, 'oferta')))
    if (snap.exists()) datos = snap.data()
  } catch (err) {
    console.warn('No se pudieron leer los umbrales de la oferta; se usan los de omisión:', motivoFallo(err))
  }
  return Object.fromEntries(UMBRALES.map((b) => [b.campo, interpretar(b, datos[b.campo]).valor]))
}

/** En qué Stripe cobra la página: 'prod' o 'dev' («Pruebas»). Lanza si Firestore no se puede leer. */
export async function leerAmbienteCobro() {
  const bandera = BANDERAS.find((b) => b.campo === 'amb_stripe')
  const snap = await conLimite(getDoc(doc(db, COLECCION, bandera.documento)))
  return interpretar(bandera, snap.exists() ? snap.data()[bandera.campo] : undefined).valor
}

/** Avisa cada vez que cambian los avisos en Firestore, con todos sus valores. Devuelve con qué dejar de escuchar. */
export function escucharAvisos(alCambiar) {
  return onSnapshot(
    doc(db, COLECCION, 'avisos'),
    (snap) => {
      const datos = snap.exists() ? snap.data() : {}
      alCambiar(Object.fromEntries(AVISOS.map((b) => [b.campo, interpretar(b, datos[b.campo]).valor])))
    },
    () => alCambiar({ ...AVISOS_POR_OMISION })
  )
}

/** Por qué no se pudo leer o guardar, en pocas palabras. */
export function motivoFallo(err) {
  if (err?.code === 'permission-denied') return 'Firestore no lo permitió'
  if (err?.message === 'sin-respuesta' || err?.code === 'unavailable') return 'Firestore no respondió a tiempo'
  return err?.code || err?.message || 'error desconocido'
}
