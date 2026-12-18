<script>
  // Panel de /admin → «Usuarios»: los documentos de usuarios_ig (Firestore), del registro más reciente
  // al más antiguo y de 50 en 50, con lo que anotó de cada uno la bitácora del servidor. Solo lectura:
  // un clic en un usuario abre su ficha.
  import { onMount } from 'svelte'
  import DetalleUsuario from './DetalleUsuario.svelte'
  import { motivoFallo } from './banderas'
  import { POR_PAGINA_USUARIOS } from './usuarios'

  let {
    busqueda = '', // lo que se buscó en la barra del admin; vacío = la lista completa
    contar, // async () => cuántos documentos tiene la colección
    listar, // async (cursor) => { usuarios, cursor, hayMas }
    buscar, // async (texto) => usuarios
    actividad, // async (uids) => { desde, porUid }: la bitácora del servidor
    detalle, // async (uid) => la ficha que arma el servidor
    umbrales, // async () => los umbrales de la oferta de compra, para la ficha
    uidPropio = null, // el uid de quien tiene la sesión: su fila va en otro color y solo su ficha lleva el interruptor de exención
    fijarExencion, // async (usuario, exento) => los campos que cambió en su documento
    fijarOferta, // async (usuario, poner) => igual, para probar la compra (también solo en su ficha)
    ambienteCobro, // async () => 'prod' | 'dev': en qué Stripe cobra la página
    ocupado = $bindable(false) // true mientras lee, para no recargarlo a medias
  } = $props()

  let fase = $state('cargando') // cargando | listo | error
  let motivo = $state('')
  let negado = $state(false) // las reglas de Firestore no dejaron leer la colección
  let termino = $state('')
  let usuarios = $state.raw([])
  let total = $state(null)
  let hayMas = $state(false)
  let cargandoMas = $state(false)
  let errorMas = $state('')
  let cursor = null
  // uid → su actividad en la bitácora (null = nada anotado). Si no se pudo leer, esas columnas
  // salen con guion en vez de cifras.
  let actividadDe = $state.raw({})
  let desde = $state(null)
  let sinBitacora = $state(false)
  let abierto = $state(null)
  // La fila de quien tiene la sesión va siempre hasta arriba. Si su registro no cae en las páginas ya
  // leídas, se trae aparte por su uid (y no se repite cuando después llega en otra página).
  let propio = $state.raw(null)
  const esPropio = (u) => uidPropio !== null && u.uid === uidPropio
  const filas = $derived.by(() => {
    const mio = usuarios.find(esPropio) ?? (termino ? null : propio)
    return mio ? [mio, ...usuarios.filter((u) => !esPropio(u))] : usuarios
  })
  // Los umbrales de la oferta, para resaltar el contador que ya llegó al suyo. Si no llegan, no se resalta nada.
  let limites = $state.raw(null)
  const alcanzo = (valor, campo) => limites?.[campo] != null && (valor ?? 0) >= limites[campo]
  // El botón que abrió la ficha, para regresarle el foco al cerrarla.
  let origen = null

  $effect(() => {
    ocupado = fase === 'cargando' || cargandoMas
  })

  // Las fechas van en dos renglones (el día y, abajo, la hora) para que la tabla quepa a lo ancho.
  const formatoFecha = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short' })
  const formatoHora = new Intl.DateTimeFormat('es-MX', { timeStyle: 'short' })
  const dia = (v) => formatoFecha.format(new Date(v))
  const hora = (v) => formatoHora.format(new Date(v))
  const formatoDia = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' })
  const cifra = (v) => (v === null || v === undefined ? '—' : v.toLocaleString('es-MX'))
  const diaDesde = $derived(desde ? formatoDia.format(new Date(desde)) : null)
  // Los que no tienen fecha_registro no salen en la lista ordenada; se nota al llegar al final.
  const sinFecha = $derived(!termino && !hayMas && total !== null ? Math.max(0, total - usuarios.length) : 0)

  // Una cifra de la bitácora: "…" mientras llega, guion si no se pudo leer.
  function deBitacora(uid, campo) {
    if (!(uid in actividadDe)) return sinBitacora ? '—' : '…'
    return cifra(actividadDe[uid]?.[campo] ?? 0)
  }

  // La bitácora es un extra: si falla, la lista se queda como está.
  async function completar(lista) {
    const faltan = [...new Set(lista.map((u) => u.uid))].filter((uid) => !(uid in actividadDe))
    if (faltan.length === 0) return
    try {
      const respuesta = await actividad(faltan)
      desde = respuesta.desde
      actividadDe = { ...actividadDe, ...Object.fromEntries(faltan.map((uid) => [uid, respuesta.porUid[uid] ?? null])) }
    } catch (err) {
      console.error('No se pudo leer la actividad de los usuarios:', err)
      sinBitacora = true
    }
  }

  async function cargar() {
    fase = 'cargando'
    errorMas = ''
    try {
      if (termino) {
        usuarios = await buscar(termino)
        hayMas = false
      } else {
        // El total es un extra: si el conteo falla, la lista sale sin él.
        const [pagina, n] = await Promise.all([listar(null), contar().catch(() => null)])
        usuarios = pagina.usuarios
        cursor = pagina.cursor
        hayMas = pagina.hayMas
        total = n
      }
      fase = 'listo'
      completar(usuarios)
      traerPropio()
    } catch (err) {
      console.error('No se pudieron leer los usuarios:', err)
      negado = err?.code === 'permission-denied'
      motivo = motivoFallo(err)
      fase = 'error'
    }
  }

  // Un extra: si falla, su fila sale donde le toque por fecha.
  async function traerPropio() {
    if (termino || uidPropio === null || propio || usuarios.some(esPropio)) return
    try {
      const mio = (await buscar(uidPropio)).find(esPropio)
      if (mio) {
        propio = mio
        completar([mio])
      }
    } catch (err) {
      console.error('No se pudo leer tu propio usuario:', err)
    }
  }

  async function cargarMas() {
    if (cargandoMas || !cursor) return
    cargandoMas = true
    errorMas = ''
    try {
      const pagina = await listar(cursor)
      usuarios = [...usuarios, ...pagina.usuarios]
      cursor = pagina.cursor ?? cursor
      hayMas = pagina.hayMas
      completar(pagina.usuarios)
    } catch (err) {
      console.error('No se pudieron leer más usuarios:', err)
      errorMas = motivoFallo(err)
    } finally {
      cargandoMas = false
    }
  }

  function abrir(usuario, evento) {
    origen = evento.currentTarget
    abierto = usuario
  }

  // Lo que ya se guardó en el documento de un usuario, reflejado en su fila y en la ficha abierta.
  function reflejar(actual, valores, cambios) {
    const nuevo = { ...actual, ...valores, campos: { ...actual.campos, ...cambios } }
    usuarios = usuarios.map((u) => (u.id === nuevo.id ? nuevo : u))
    if (propio?.id === nuevo.id) propio = nuevo
    if (abierto?.id === nuevo.id) abierto = nuevo
  }

  async function cambiarExencion(exento) {
    const actual = abierto
    const cambios = await fijarExencion(actual, exento)
    reflejar(actual, { exento, ofertaCompra: exento ? false : actual.ofertaCompra }, cambios)
  }

  async function cambiarOferta(poner) {
    const actual = abierto
    const cambios = await fijarOferta(actual, poner)
    reflejar(actual, { ofertaCompra: poner, lifetime: poner ? false : actual.lifetime }, cambios)
  }

  function cerrarDetalle() {
    abierto = null
    origen?.focus()
    origen = null
  }

  onMount(() => {
    termino = busqueda.trim()
    cargar()
    umbrales?.()
      .then((u) => (limites = u))
      .catch((err) => console.error('No se pudieron leer los umbrales de la oferta:', err))
  })
</script>

{#snippet cuando(v)}
  {#if v === null || v === undefined}—{:else}{dia(v)}<span class="sub">{hora(v)}</span>{/if}
{/snippet}

<div class="panel">
  {#if fase === 'cargando'}
    <div class="vacio">Cargando…</div>
  {:else if fase === 'error'}
    <div class="vacio">
      {#if negado}
        <p><strong>Firestore no deja que esta cuenta lea la lista de usuarios.</strong></p>
        <p>La colección <code>usuarios_ig</code> la protegen las reglas de Firestore del proyecto: para verla aquí, tienen que dejar que tu cuenta la lea completa.</p>
      {:else}
        <p>No se pudieron leer los usuarios: {motivo}.</p>
      {/if}
      <button type="button" class="boton secundario" onclick={cargar}>Reintentar</button>
    </div>
  {:else if usuarios.length === 0}
    <div class="vacio">{termino ? `Ningún usuario coincide con "${termino}".` : 'Todavía no hay usuarios.'}</div>
  {:else}
    <div class="tabla-scroll">
      <table>
        <thead>
          <tr>
            <th>Usuario</th>
            <th>Registro</th>
            <th>Último uso</th>
            <th>País</th>
            <th class="num">Créditos</th>
            <th class="num">Usos</th>
            <th class="num">Ritmo</th>
            <th class="num">Racha</th>
            <th class="num">Explícitos</th>
            <th class="num">En una hora</th>
            <th class="num" title={diaDesde ? `Las que anotó la bitácora desde el ${diaDesde}` : 'Las que anotó la bitácora'}>Imágenes</th>
            <th>Última imagen</th>
            <th class="num">Clics en comprar</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          {#each filas as u (u.id)}
            <tr class:propia={esPropio(u)}>
              <td>
                <button type="button" class="enlace" onclick={(e) => abrir(u, e)}>{u.nombre ?? u.correo ?? 'Sin nombre'}</button>
                {#if esPropio(u)}<span class="marca violeta">Tú</span>{/if}
                {#if u.nombre && u.correo}<span class="sub">{u.correo}</span>{/if}
              </td>
              <td>{@render cuando(u.registro)}</td>
              <td>{@render cuando(u.ultimoUso)}</td>
              <td>{u.pais ?? '—'}</td>
              <td class="num">{cifra(u.creditos)}</td>
              <td class="num">{cifra(u.usos)}</td>
              <td class="num" class:alcanzado={alcanzo(u.ritmo, 'ritmo')}>{cifra(u.ritmo)}</td>
              <td class="num" class:alcanzado={alcanzo(u.racha, 'streak')}>{cifra(u.racha)}</td>
              <td class="num" class:alcanzado={alcanzo(u.explicitos, 'explicit')}>{cifra(u.explicitos)}</td>
              <td class="num" class:alcanzado={alcanzo(u.estaHora, 'esta_hora')}>{cifra(u.estaHora)}</td>
              <td class="num">{deBitacora(u.uid, 'generaciones')}</td>
              <td>{@render cuando(actividadDe[u.uid]?.ultima)}</td>
              <td class="num">{deBitacora(u.uid, 'clicsComprar')}</td>
              <td class="marcas">
                {#if u.ofertaCompra}<span class="marca ambar">Oferta de compra</span>{/if}
                {#if u.exento}<span class="marca azul">Exento de oferta</span>{/if}
                {#if u.lifetime}<span class="marca verde">Lifetime</span>{/if}
                {#if u.faceid}<span class="marca azul">FaceID</span>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <div class="pie">
      <span>
        {#if termino}
          {usuarios.length} {usuarios.length === 1 ? 'usuario' : 'usuarios'} con "{termino}"
        {:else if total !== null}
          {cifra(usuarios.length)} de {cifra(total)} usuarios
        {:else}
          {cifra(usuarios.length)} usuarios
        {/if}
      </span>
      {#if hayMas}
        <div class="mas">
          {#if errorMas}<span class="falla" role="alert">No se pudieron leer más: {errorMas}.</span>{/if}
          <button type="button" class="boton secundario" onclick={cargarMas} disabled={cargandoMas}>
            {cargandoMas ? 'Cargando…' : `Cargar ${POR_PAGINA_USUARIOS} más`}
          </button>
        </div>
      {/if}
    </div>
  {/if}

  <div class="notas">
    <p>
      <strong>Usuarios</strong>: los documentos de <code>usuarios_ig</code> en Firestore, del registro más reciente al más antiguo y de
      {POR_PAGINA_USUARIOS} en {POR_PAGINA_USUARIOS} (cada usuario leído cuenta como una lectura de Firestore).
      {#if sinFecha}{cifra(sinFecha)} {sinFecha === 1 ? 'documento no tiene' : 'documentos no tienen'} fecha de registro y no salen en la lista; se encuentran buscándolos.{/if}
    </p>
    <p><strong>Buscar</strong>: Firestore solo encuentra por cómo empieza el texto: el correo, o el nombre tal como está escrito. También encuentra el uid exacto.</p>
    <p>
      <strong>Créditos</strong> y <strong>usos</strong>: los contadores de su documento en Firestore. <strong>Imágenes</strong>, <strong>última imagen</strong> y
      <strong>clics en comprar</strong>: lo que anotó la bitácora del servidor{diaDesde ? `, que empieza el ${diaDesde}` : ''}.
    </p>
    <p>
      <strong>Ritmo</strong>, <strong>racha</strong>, <strong>explícitos</strong> y <strong>en una hora</strong>: los contadores que disparan la oferta de compra{limites
        ? ` (umbrales: ${cifra(limites.ritmo)}, ${cifra(limites.streak)}, ${cifra(limites.explicit)} y ${cifra(limites.esta_hora)}; se cambian en «Banderas»)`
        : ''}. Sale resaltado el que ya llegó a su umbral. «En una hora» es lo que quedó en su última imagen: no baja solo.
    </p>
    <p>
      <strong>Oferta de compra</strong>: rebasó un umbral y, mientras <code>action_call</code> siga en true, la página le muestra la oferta en vez de generar.
      <strong>Lifetime</strong>: ya compró el acceso para siempre (<code>lifetime</code>) y la página no le vuelve a mostrar la oferta; los datos de la compra están en su ficha.
      <strong>FaceID</strong>: el campo <code>enabled_faceid</code> de su documento; hoy la página no lo consulta.
    </p>
  </div>
</div>

{#if abierto}
  <DetalleUsuario
    usuario={abierto}
    {detalle}
    {umbrales}
    cambiarExencion={fijarExencion && abierto.uid === uidPropio ? cambiarExencion : null}
    cambiarOferta={fijarOferta && abierto.uid === uidPropio ? cambiarOferta : null}
    {ambienteCobro}
    cerrar={cerrarDetalle}
  />
{/if}

<style>
  /* Las tablas del admin: mismos colores, tamaños y espacios que las demás pestañas. */
  .vacio {
    padding: 3rem 1rem;
    text-align: center;
    color: #64748b;
  }

  .vacio p {
    margin: 0 auto 0.8rem;
    max-width: 560px;
    line-height: 1.5;
  }

  .vacio strong {
    color: #333;
  }

  .tabla-scroll {
    overflow-x: auto;
  }

  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 0.85rem;
  }

  th {
    text-align: left;
    background: #f8fafc;
    color: #475569;
    font-weight: 600;
    padding: 0.6rem 0.5rem;
    border-bottom: 2px solid #e5e7eb;
    white-space: nowrap;
  }

  td {
    padding: 0.5rem 0.5rem;
    border-bottom: 1px solid #f1f5f9;
    white-space: nowrap;
    vertical-align: top;
    color: #333;
  }

  th.num,
  td.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  /* Los títulos de las cifras son más anchos que sus números: se parten en renglones. */
  th.num {
    white-space: normal;
    min-width: 3.5rem;
    vertical-align: bottom;
  }

  th {
    vertical-align: bottom;
  }

  /* El contador que ya llegó a su umbral: fondo y negrita, no solo color. */
  td.alcanzado {
    background: #fef3c7;
    color: #92400e;
    font-weight: 700;
  }

  tbody tr:hover {
    background: #f8fafc;
  }

  .enlace {
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    font-weight: 600;
    color: #2563eb;
    cursor: pointer;
    text-align: left;
  }

  /* La fila de quien tiene la sesión. Las celdas que llegaron a su umbral conservan su ámbar. */
  tr.propia,
  tbody tr.propia:hover {
    background: #ede9fe;
  }

  tr.propia td:first-child {
    box-shadow: inset 4px 0 0 #7c3aed;
  }

  tr.propia .enlace {
    color: #6d28d9;
  }

  tr.propia .sub {
    color: #475569;
  }

  .enlace:hover {
    text-decoration: underline;
  }

  .enlace:focus-visible,
  .boton:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }

  .sub {
    display: block;
    color: #64748b;
    font-size: 0.78rem;
    margin-top: 0.15rem;
  }

  .marcas {
    white-space: normal;
  }

  .marca {
    display: inline-block;
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
    margin: 0 0.25rem 0.2rem 0;
  }

  .marca.verde {
    background: #dcfce7;
    color: #166534;
  }

  .marca.ambar {
    background: #fef3c7;
    color: #92400e;
  }

  .marca.azul {
    background: #dbeafe;
    color: #1e40af;
  }

  .marca.violeta {
    background: #6d28d9;
    color: white;
    margin: 0 0 0 0.35rem;
  }

  .pie {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    padding: 0.8rem 1rem;
    color: #64748b;
    font-size: 0.88rem;
  }

  .mas {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    flex-wrap: wrap;
  }

  .falla {
    color: #b91c1c;
  }

  .notas {
    padding: 0.8rem 1rem 1rem;
    color: #64748b;
    font-size: 0.82rem;
    line-height: 1.5;
    border-top: 1px solid #e5e7eb;
  }

  .notas p {
    margin: 0.25rem 0;
  }

  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: #334155;
  }

  .boton {
    background: #4a90e2;
    color: white;
    border: 2px solid #4a90e2;
    padding: 0.4rem 0.9rem;
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.9rem;
    transition: all 0.2s ease;
  }

  .boton.secundario {
    background: white;
    color: #2563eb;
    border-color: #cbd5e1;
  }

  .boton.secundario:hover:not(:disabled) {
    background: #eff6ff;
    border-color: #4a90e2;
  }

  .boton:disabled {
    opacity: 0.45;
    cursor: default;
  }

  @media (prefers-reduced-motion: reduce) {
    .boton {
      transition: none;
    }
  }
</style>
