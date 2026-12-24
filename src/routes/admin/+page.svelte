<script>
  // Visor de las bitácoras (SQLite del servidor). Solo entra quien esté en ADMIN_EMAILS:
  // lo decide el servidor en /api/admin/datos, aquí solo se muestra lo que responda.
  import { untrack } from 'svelte'
  import LoginButton from '$lib/LoginButton.svelte'
  import MedidoresCuota from '$lib/MedidoresCuota.svelte'
  import EditorCuotas from '$lib/EditorCuotas.svelte'
  import PanelBanderas from '$lib/PanelBanderas.svelte'
  import PanelUsuarios from '$lib/PanelUsuarios.svelte'
  import PanelEstudio from '$lib/PanelEstudio.svelte'
  import PanelProbador from '$lib/PanelProbador.svelte'
  import { anotarBanderasEnHistorial } from '$lib/estudio'
  import PanelLaboratorio from '$lib/PanelLaboratorio.svelte'
  import { leerBanderas, guardarBandera, leerUmbralesOferta, leerAmbienteCobro } from '$lib/banderas'
  import { contarUsuarios, listarUsuarios, buscarUsuarios, fijarExencionOferta, fijarOferta } from '$lib/usuarios'
  import { user, loading } from '$lib/authStore'
  import { getJSON, postJSON } from '$lib/api'
  import { nombreDeMejora, nombreDelTexto } from '$lib/mejora'
  import { leerCuotaHf, guardarCuotaHf, escucharCuotaHf } from '$lib/firebase'
  import { proveedores, process_cost, cuota_diaria, cuotaDiariaDe, imagenesPosibles } from '$lib/proveedores'
  import { recargaAtrasada } from '$lib/recarga'

  // Las recargas diarias por omisión (PRO y gratis), para explicarlas en las notas.
  const recargas = [...new Set(Object.values(cuota_diaria))].sort((a, b) => b - a)
  const miles = (v) => v.toLocaleString('es-MX')
  // La recarga diaria de una cuenta: la fijada en «Editar cuotas» o, si no hay, la que le toca por omisión.
  const recargaDe = (c) => c.recarga ?? cuotaDiariaDe(c.nombre, c.hf?.pro)
  // Solo las cuentas de la rotación llevan contador; las demás (como "costo") se listan por sus usos.
  const llevaContador = (c) => proveedores.includes(c.nombre)

  const TABLAS = [
    {
      id: 'creacion',
      nombre: 'Generaciones',
      buscar: 'correo, prompt o proveedor',
      columnas: [
        ['createdAt', 'Fecha', 'fecha'],
        ['correo', 'Correo', 'correo'],
        ['pais', 'País'],
        ['prompt', 'Prompt', 'largo'],
        ['mejora', 'Mejora', 'mejora'],
        ['promptType', 'Tipo'],
        ['personajes', 'Personajes', 'medio'],
        ['estilo', 'Estilos', 'largo'],
        ['estiloAgregado', 'Estilo agregado'],
        ['proveedor', 'Proveedor'],
        ['seed', 'Seed'],
        ['calificacion', '★', 'estrellas'],
        ['usos', 'Usos']
      ]
    },
    {
      id: 'action_call',
      nombre: 'Ofertas de compra',
      buscar: 'correo o nombre',
      columnas: [
        ['updatedAt', 'Actualizado', 'fecha'],
        ['email', 'Correo'],
        ['displayName', 'Nombre'],
        ['triggerAction', 'Disparador'],
        ['countryIp', 'País'],
        ['creditos', 'Créditos'],
        ['usos', 'Usos'],
        ['ritmo', 'Ritmo', 'decimal'],
        ['streak', 'Racha'],
        ['explicitCounter', 'Explícitos'],
        ['ultimoUso', 'Último uso']
      ]
    },
    {
      id: 'funel_compra',
      nombre: 'Embudo de compra',
      buscar: 'correo o acción',
      columnas: [
        ['createdAt', 'Fecha', 'fecha'],
        ['mail', 'Correo'],
        ['usuario', 'Usuario'],
        ['accion', 'Acción']
      ]
    }
  ]

  // Abre en «Tokens de HF».
  let tablaId = $state('tokens')
  let pagina = $state(1)
  let texto = $state('')
  let busqueda = $state('')
  let datos = $state(null)
  let resumen = $state(null)
  // Pestaña "Tokens de HF": una fila por cuenta, con su cuota real (la lee el servidor) y su contador y su
  // recarga diaria leídos de Firestore.
  let tokens = $state(null)
  let editandoCuotas = $state(false)
  // Pestañas "Usuarios" y "Banderas": el panel lee de Firestore por su cuenta. Aquí solo se confirma
  // que quien entra es administrador (lo decide el servidor) y, para actualizar o buscar, se vuelve a montar.
  let vueltaPanel = $state(0)
  let panelOcupado = $state(false)
  // Para el estudio de ventas: cada vez que se leen o se cambian las banderas, el servidor anota en su
  // historial las que cambiaron, y así se sabe qué valía cada una en cualquier fecha.
  async function leerBanderasYAnotar() {
    const lista = await leerBanderas()
    anotarBanderasEnHistorial(lista)
    return lista
  }
  async function guardarBanderaYAnotar(bandera, valor) {
    const respuesta = await guardarBandera(bandera, valor)
    anotarBanderasEnHistorial([{ ...bandera, valor }])
    return respuesta
  }
  let cargando = $state(false)
  let estado = $state('espera') // espera | ok | sin-acceso | error
  let mensajeError = $state('')
  let pedido = 0

  const tabla = $derived(TABLAS.find((t) => t.id === tablaId))
  const paginas = $derived(datos ? Math.max(1, Math.ceil(datos.total / datos.porPagina)) : 1)

  const totalTokens = $derived.by(() => {
    const suma = { ok24h: 0, ok7d: 0, okTotal: 0, sinCuota24h: 0, errores24h: 0 }
    for (const c of tokens?.cuentas ?? []) {
      for (const campo of Object.keys(suma)) suma[campo] += c.uso[campo]
    }
    return suma
  })

  // Contadores en vivo: mientras la pestaña está abierta, cada cambio en Firestore (una imagen que
  // descuenta, la recarga del cron, un guardado) mueve la fila sin recargar. Y como ese cambio avisa que
  // hubo una imagen, poco después se le vuelve a pedir al servidor la cuota real, la de los medidores.
  let dejarDeEscuchar = []
  let relojCuotas

  function pararCuotas() {
    clearTimeout(relojCuotas)
    for (const parar of dejarDeEscuchar) parar()
    dejarDeEscuchar = []
  }

  function refrescarPronto() {
    clearTimeout(relojCuotas)
    relojCuotas = setTimeout(async () => {
      const turno = pedido
      try {
        const respuesta = await getJSON('/admin/tokens')
        if (turno !== pedido || !tokens) return
        const nuevas = new Map(respuesta.cuentas.map((c) => [c.nombre, c]))
        tokens.cuentas = tokens.cuentas.map((c) => ({ ...c, ...nuevas.get(c.nombre) }))
        resumen = respuesta.resumen ?? resumen
      } catch (err) {
        console.warn('No se pudieron refrescar las cuotas:', err?.message)
      }
    }, 4000)
  }

  function escucharCuotas(nombres) {
    pararCuotas()
    dejarDeEscuchar = nombres.map((nombre) =>
      escucharCuotaHf(nombre, (cuota) => {
        if (!tokens) return
        const contador = cuota.existe ? (cuota.segundos ?? 0) : null
        if (tokens.cuentas.find((c) => c.nombre === nombre)?.contador !== contador) refrescarPronto()
        tokens.cuentas = tokens.cuentas.map((c) =>
          c.nombre === nombre
            ? {
                ...c,
                contador,
                recarga: cuota.recarga ?? null,
                ultimaRecarga: cuota.ultimaRecarga ?? null
              }
            : c
        )
      })
    )
  }

  // Al salir de /admin se deja de escuchar.
  $effect(() => pararCuotas)

  async function cargarTokens() {
    const turno = ++pedido
    cargando = true
    try {
      const respuesta = await getJSON('/admin/tokens')
      // Si el contador de una cuenta no se puede leer, esa fila sale sin él en vez de tumbar la pestaña.
      const cuotas = await Promise.all(
        respuesta.cuentas.map((c) => (llevaContador(c) ? leerCuotaHf(c.nombre).catch(() => null) : null))
      )
      if (turno !== pedido) return
      resumen = respuesta.resumen ?? resumen
      tokens = {
        ...respuesta,
        cuentas: respuesta.cuentas.map((c, i) => ({
          ...c,
          contador: cuotas[i]?.existe ? (cuotas[i].segundos ?? 0) : null,
          // null = nadie la ha fijado; se usa la que le toca por omisión (ver recargaDe).
          recarga: cuotas[i]?.recarga ?? null,
          // Cuándo la recargó el cron por última vez (ms); null si todavía no anota ninguna.
          ultimaRecarga: cuotas[i]?.ultimaRecarga ?? null
        }))
      }
      escucharCuotas(tokens.cuentas.filter(llevaContador).map((c) => c.nombre))
      estado = 'ok'
    } catch (err) {
      if (turno !== pedido) return
      pararCuotas()
      tokens = null
      estado = err?.status === 403 ? 'sin-acceso' : 'error'
      mensajeError = err?.message || 'No se pudo cargar'
    } finally {
      if (turno === pedido) cargando = false
    }
  }

  async function cargarPanel() {
    const turno = ++pedido
    cargando = true
    try {
      const { admin } = await getJSON('/admin/yo')
      if (turno !== pedido) return
      if (admin !== true) {
        estado = 'sin-acceso'
        return
      }
      vueltaPanel++
      estado = 'ok'
    } catch (err) {
      if (turno !== pedido) return
      estado = err?.status === 403 ? 'sin-acceso' : 'error'
      mensajeError = err?.message || 'No se pudo cargar'
    } finally {
      if (turno === pedido) cargando = false
    }
  }

  async function cargar() {
    if (tablaId === 'tokens') return cargarTokens()
    if (tablaId === 'banderas' || tablaId === 'usuarios' || tablaId === 'laboratorio' || tablaId === 'estudio' || tablaId === 'probador') return cargarPanel()
    const turno = ++pedido
    cargando = true
    try {
      const params = new URLSearchParams({ tabla: tablaId, pagina: String(pagina), q: busqueda })
      const respuesta = await getJSON(`/admin/datos?${params}`)
      if (turno !== pedido) return
      datos = respuesta
      resumen = respuesta.resumen
      estado = 'ok'
    } catch (err) {
      if (turno !== pedido) return
      datos = null
      estado = err?.status === 403 ? 'sin-acceso' : 'error'
      mensajeError = err?.message || 'No se pudo cargar'
    } finally {
      if (turno === pedido) cargando = false
    }
  }

  // Al iniciar o cerrar sesión se vuelve a pedir (o se limpia).
  $effect(() => {
    const hayUsuario = Boolean($user)
    untrack(() => {
      if (hayUsuario) {
        cargar()
      } else {
        pedido++
        pararCuotas()
        datos = null
        resumen = null
        tokens = null
        editandoCuotas = false
        vueltaPanel = 0
        panelOcupado = false
        estado = 'espera'
      }
    })
  })

  // Lo que la pestaña "Usuarios" le pide al servidor: la bitácora de cada usuario.
  const actividadUsuarios = (uids) => getJSON(`/admin/usuarios?${new URLSearchParams({ uids: uids.join(',') })}`)
  const detalleUsuario = (uid) => getJSON(`/admin/usuarios/${encodeURIComponent(uid)}`)

  // Lo que la pestaña "Laboratorio" le pide al servidor: el estado de las casillas y sus cambios.
  const leerLaboratorio = () => getJSON('/admin/laboratorio')
  const aplicarModeloLab = (casilla, modelo) => postJSON('/admin/laboratorio', { casilla, modelo })
  const reiniciarCasillaLab = (casilla) => postJSON('/admin/laboratorio', { casilla, accion: 'reiniciar' })

  // Lo que la pestaña "Probador" le pide al servidor: con qué modelo e instrucciones se prueba, y lo
  // que contestan el clasificador y el detector de estilos a cada prompt.
  const leerProbador = () => getJSON('/admin/probador')
  const probarClasificadores = (prompts, veces, personajes) => postJSON('/admin/probador', { prompts, veces, personajes })

  function cerrarEditorCuotas(huboCambios) {
    editandoCuotas = false
    if (huboCambios) cargarTokens()
  }

  function cambiarTabla(id) {
    if (id === tablaId) return
    tablaId = id
    pararCuotas()
    vueltaPanel = 0
    pagina = 1
    texto = ''
    busqueda = ''
    datos = null
    cargar()
  }

  function buscar(e) {
    e.preventDefault()
    busqueda = texto.trim()
    pagina = 1
    cargar()
  }

  function limpiar() {
    texto = ''
    busqueda = ''
    pagina = 1
    cargar()
  }

  function irA(n) {
    pagina = Math.min(paginas, Math.max(1, n))
    cargar()
  }

  const formatoFecha = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' })

  function celda(valor, tipo) {
    // Quien usa las imágenes gratis sin cuenta no tiene correo.
    if (tipo === 'correo' && !valor) return 'sin cuenta'
    // Cómo se mejoró el prompt antes de crear; '—' en las filas de antes de que se anotara.
    if (tipo === 'mejora') return nombreDeMejora(valor)
    if (valor === null || valor === undefined || valor === '') return '—'
    if (tipo === 'fecha') return formatoFecha.format(new Date(valor))
    if (tipo === 'estrellas') return valor > 0 ? '★'.repeat(valor) : '—'
    if (tipo === 'decimal') return Number(valor).toFixed(2)
    if (typeof valor === 'boolean') return valor ? 'sí' : 'no'
    return String(valor)
  }
</script>

<svelte:head>
  <title>Administración · Splashmix</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main>
  <div class="header-top">
    <div class="header-left">
      <a href="/" class="logo" data-sveltekit-reload>
        <span>splashmix.ink</span>
        <span>🐙</span>
      </a>
      <span class="seccion">Administración</span>
    </div>
    <div class="header-right">
      <a href="/" class="volver" data-sveltekit-reload>← Volver a la app</a>
      <LoginButton />
    </div>
  </div>

  <div class="contenido">
    {#if $loading}
      <div class="aviso">Cargando…</div>
    {:else if !$user}
      <div class="aviso">
        <h2>Sección de administración</h2>
        <p>Inicia sesión con tu cuenta de Google para continuar.</p>
      </div>
    {:else if estado === 'sin-acceso'}
      <div class="aviso">
        <h2>Sin acceso</h2>
        <p>La cuenta <strong>{$user.email}</strong> no es administradora de este sitio.</p>
        <a href="/" class="boton" data-sveltekit-reload>Volver a la app</a>
      </div>
    {:else if estado === 'error'}
      <div class="aviso">
        <h2>No se pudo cargar</h2>
        <p>{mensajeError}</p>
        <button class="boton" onclick={cargar}>Reintentar</button>
      </div>
    {:else}
      {#if resumen}
        <div class="resumen">
          <div class="dato"><span class="numero">{resumen.generaciones}</span><span class="etiqueta">Imágenes generadas</span></div>
          <div class="dato"><span class="numero">{resumen.ultimas24h}</span><span class="etiqueta">Registros en 24 h</span></div>
          <div class="dato"><span class="numero">{resumen.usuarios}</span><span class="etiqueta">Usuarios distintos</span></div>
          <div class="dato"><span class="numero">{resumen.calificacion ? resumen.calificacion.toFixed(1) : '—'}</span><span class="etiqueta">Calificación promedio</span></div>
          <div class="dato"><span class="numero">{resumen.errores}</span><span class="etiqueta">Errores de generación</span></div>
          <div class="dato"><span class="numero">{resumen.clicsComprar}</span><span class="etiqueta">Clics en comprar</span></div>
          {#if resumen.gratis}
            {@const g = resumen.gratis}
            <div class="dato" title="Se reinicia a medianoche, hora de la Ciudad de México. El tope se cambia en «Banderas».">
              <span class="numero">{g.imagenes} <span class="de">de {g.tope}</span></span>
              <span class="etiqueta">Gratis sin cuenta hoy · {g.conexiones} {g.conexiones === 1 ? 'conexión' : 'conexiones'}</span>
            </div>
          {/if}
        </div>
      {/if}

      <div class="tarjeta">
        <div class="barra">
          <div class="pestanas">
            {#each TABLAS as t (t.id)}
              <button class="pestana" class:activa={t.id === tablaId} onclick={() => cambiarTabla(t.id)}>{t.nombre}</button>
            {/each}
            <button class="pestana" class:activa={tablaId === 'usuarios'} onclick={() => cambiarTabla('usuarios')}>Usuarios</button>
            <button class="pestana" class:activa={tablaId === 'tokens'} onclick={() => cambiarTabla('tokens')}>Tokens de HF</button>
            <button class="pestana" class:activa={tablaId === 'banderas'} onclick={() => cambiarTabla('banderas')}>Banderas</button>
            <button class="pestana" class:activa={tablaId === 'laboratorio'} onclick={() => cambiarTabla('laboratorio')}>Laboratorio</button>
            <button class="pestana" class:activa={tablaId === 'estudio'} onclick={() => cambiarTabla('estudio')}>Estudio</button>
            <button class="pestana" class:activa={tablaId === 'probador'} onclick={() => cambiarTabla('probador')}>Probador</button>
          </div>
          {#if tablaId === 'tokens'}
            <div class="acciones">
              <button class="boton" disabled={!tokens || cargando} onclick={() => (editandoCuotas = true)}>Editar cuotas</button>
              <button class="boton secundario" disabled={cargando} onclick={cargarTokens}>Actualizar</button>
            </div>
          {:else if tablaId === 'estudio' || tablaId === 'probador'}
            <div class="acciones"></div>
          {:else if tablaId === 'banderas' || tablaId === 'laboratorio'}
            <div class="acciones">
              <button class="boton secundario" disabled={cargando || panelOcupado} onclick={cargarPanel}>Actualizar</button>
            </div>
          {:else}
            <form class="buscador" onsubmit={buscar}>
              <input
                type="search"
                bind:value={texto}
                placeholder={`Buscar por ${tabla?.buscar ?? 'correo, nombre o uid'}`}
                aria-label="Buscar"
              />
              <button type="submit" class="boton">Buscar</button>
              {#if busqueda}
                <button type="button" class="boton secundario" onclick={limpiar}>Quitar filtro</button>
              {/if}
            </form>
          {/if}
        </div>

        {#if tablaId === 'tokens'}
          {#if !tokens}
            <div class="vacio">Cargando…</div>
          {:else}
            <MedidoresCuota cuentas={tokens.cuentas} atenuada={cargando} />
            <div class="tabla-scroll" class:atenuada={cargando}>
              <table>
                <thead>
                  <tr>
                    <th>Cuenta</th>
                    <th>Token</th>
                    <th>Contador de cuota</th>
                    <th>Recarga diaria</th>
                    <th>Última recarga</th>
                    <th class="num">Usos en 24 h</th>
                    <th class="num">7 días</th>
                    <th class="num">Total</th>
                    <th class="num">Sin cuota (24 h)</th>
                    <th class="num">Errores (24 h)</th>
                    <th class="num">Duración media</th>
                    <th>Último uso</th>
                  </tr>
                </thead>
                <tbody>
                  {#each tokens.cuentas as c (c.nombre)}
                    <tr class:apagada={!c.tieneToken}>
                      <td>
                        <strong>{c.nombre}</strong>
                        <span class="sub">
                          {#if c.turno}{c.turno}.º en la rotación{:else}no rota{/if}
                        </span>
                        {#if c.hf?.usuario}
                          <span class="sub">HF: {c.hf.usuario}{c.hf.pro ? ' · PRO' : ''}</span>
                        {/if}
                      </td>
                      <td>
                        {#if !c.tieneToken}
                          <span class="marca gris">sin token</span>
                        {:else}
                          <code>…{c.sufijo}</code>
                          {#if c.hf?.valido === true}
                            <span class="marca verde">vivo</span>
                          {:else if c.hf?.valido === false}
                            <span class="marca rojo">rechazado por HF</span>
                          {:else}
                            <span class="marca gris">sin comprobar</span>
                          {/if}
                          {#if c.hf?.nombreToken || c.hf?.permiso}
                            <span class="sub">{[c.hf.nombreToken, c.hf.permiso].filter(Boolean).join(' · ')}</span>
                          {/if}
                        {/if}
                      </td>
                      <td>
                        {#if c.contador === null}
                          —
                        {:else}
                          {miles(c.contador)} s
                          <span class="sub">≈ {imagenesPosibles(c.contador)} {imagenesPosibles(c.contador) === 1 ? 'imagen' : 'imágenes'}</span>
                        {/if}
                      </td>
                      <td>
                        {#if !llevaContador(c)}
                          —
                        {:else}
                          {miles(recargaDe(c))} s
                          {#if c.recarga === null}<span class="sub">por omisión</span>{/if}
                        {/if}
                      </td>
                      <td>
                        {#if !llevaContador(c)}
                          —
                        {:else if c.ultimaRecarga === null}
                          <span class="sub">sin anotar</span>
                        {:else}
                          {celda(c.ultimaRecarga, 'fecha')}
                          {#if recargaAtrasada(c.ultimaRecarga)}<span class="sub"><span class="marca ambar">atrasada</span></span>{/if}
                        {/if}
                      </td>
                      <td class="num">{c.uso.ok24h}</td>
                      <td class="num">{c.uso.ok7d}</td>
                      <td class="num">
                        {c.uso.okTotal}
                        {#if c.uso.faceidTotal}<span class="sub">{c.uso.faceidTotal} de FaceID</span>{/if}
                      </td>
                      <td class="num" class:alerta={c.uso.sinCuota24h > 0}>{c.uso.sinCuota24h}</td>
                      <td class="num" class:alerta={c.uso.errores24h > 0}>{c.uso.errores24h}</td>
                      <td class="num">{c.uso.duracionMedia ? `${c.uso.duracionMedia.toFixed(1)} s` : '—'}</td>
                      <td>{celda(c.uso.ultimoUso, 'fecha')}</td>
                    </tr>
                  {/each}
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="5">Todas las cuentas</td>
                    <td class="num">{totalTokens.ok24h}</td>
                    <td class="num">{totalTokens.ok7d}</td>
                    <td class="num">{totalTokens.okTotal}</td>
                    <td class="num">{totalTokens.sinCuota24h}</td>
                    <td class="num">{totalTokens.errores24h}</td>
                    <td colspan="2"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div class="notas">
              <p><strong>Medidores</strong>: la cuota de GPU que Hugging Face dice que lleva cada cuenta; se reinicia 24 horas después de su primer uso. El servidor la revisa antes de cada imagen y, si a una cuenta no le alcanza, sigue con la siguiente, para no gastar créditos prepagados. Por eso una cuenta PRO se deja de usar un poco antes de llegar al 100 %, y no se usa si su cuota no se puede leer. «Agotada»: ya no le alcanza ni para Face ID, lo que menos pide; a partir del 80 % avisan «Por agotarse».</p>
              <p><strong>Usos</strong>: imágenes y FaceID que salieron bien con el token de esa cuenta{tokens.desde ? ` (anotados desde el ${celda(tokens.desde, 'fecha')})` : ''}. <strong>Sin cuota</strong>: veces que Hugging Face respondió que a la cuenta ya no le quedaba GPU.</p>
              <p><strong>Contador de cuota</strong>: el estimado que lleva la app ({process_cost} s por imagen). Solo decide con qué cuenta se empieza.</p>
              <p><strong>Recarga diaria</strong>: el valor al que el contador vuelve una vez al día (lo pone el cron de <code>sulku_cuota</code> en el servidor). Las dos cifras se fijan con «Editar cuotas»; una cuenta «por omisión» recibe {recargas.map((r) => `${miles(r)} s`).join(' o ')} según la lista de ese cron.</p>
              <p><strong>Última recarga</strong>: cuándo recargó el cron a la cuenta por última vez; llenarla a mano no cuenta. «Atrasada» quiere decir que pasó más de un día sin recargarla, y «sin anotar», que el cron todavía no ha pasado por ella.</p>
              <p><strong>Duración media</strong>: lo que tardó cada llamada en los últimos 7 días, con la espera en cola incluida.</p>
              <p>Las cifras se actualizan solas unos segundos después de cada imagen.</p>
            </div>
          {/if}
        {:else if tablaId === 'usuarios'}
          {#if vueltaPanel === 0}
            <div class="vacio">Cargando…</div>
          {:else}
            {#key vueltaPanel}
              <PanelUsuarios
                {busqueda}
                contar={contarUsuarios}
                listar={listarUsuarios}
                buscar={buscarUsuarios}
                actividad={actividadUsuarios}
                detalle={detalleUsuario}
                umbrales={leerUmbralesOferta}
                uidPropio={$user.uid}
                fijarExencion={fijarExencionOferta}
                {fijarOferta}
                ambienteCobro={leerAmbienteCobro}
                bind:ocupado={panelOcupado}
              />
            {/key}
          {/if}
        {:else if tablaId === 'banderas'}
          {#if vueltaPanel === 0}
            <div class="vacio">Cargando…</div>
          {:else}
            {#key vueltaPanel}
              <PanelBanderas leer={leerBanderasYAnotar} guardar={guardarBanderaYAnotar} bind:ocupado={panelOcupado} />
            {/key}
          {/if}
          <div class="notas">
            <p>Las banderas viven en Firestore, en la colección <code>configuraciones</code> (documentos <code>stripe</code>, <code>oferta</code>, <code>avisos</code> y <code>verbose</code>), salvo los ajustes de imágenes gratis, que viven en el servidor. Los interruptores se guardan en cuanto los cambias; los números, con su botón «Guardar».</p>
            <p><strong>Por omisión</strong>: nadie la ha fijado todavía, así que vale lo que usa la app cuando no encuentra nada. Queda guardada la primera vez que la cambias.</p>
          </div>
        {:else if tablaId === 'estudio'}
          <PanelEstudio bind:ocupado={panelOcupado} />
        {:else if tablaId === 'probador'}
          <PanelProbador leer={leerProbador} probar={probarClasificadores} bind:ocupado={panelOcupado} />
        {:else if tablaId === 'laboratorio'}
          {#if vueltaPanel === 0}
            <div class="vacio">Cargando…</div>
          {:else}
            {#key vueltaPanel}
              <PanelLaboratorio leer={leerLaboratorio} aplicar={aplicarModeloLab} reiniciar={reiniciarCasillaLab} bind:ocupado={panelOcupado} />
            {/key}
          {/if}
          <div class="notas">
            <p>Cada casilla es un Space de Hugging Face con el mismo InstantID que el de producción y su propio <strong>modelo base</strong> SDXL. Con la bandera «Face ID: comparar con el laboratorio» prendida, todas generan en la misma vuelta que la imagen principal, con las mismas fotos, el mismo prompt y la misma semilla.</p>
            <p><strong>Aplicar</strong> revisa que el modelo sea SDXL, público y en formato diffusers, usa su versión fp16 si la tiene y se lo pone a la casilla. El Space se reinicia y baja el modelo: unos minutos en los que esa casilla no genera. <strong>Modelo cargado</strong> es el que dice tener el propio Space, no el que se le pidió.</p>
            <p>Los modelos turbo, lightning o LCM están hechos para pocos pasos: con los ajustes de InstantID (30 pasos, guía 5) salen quemados.</p>
          </div>
        {:else if !datos}
          <div class="vacio">Cargando…</div>
        {:else if datos.filas.length === 0}
          <div class="vacio">{busqueda ? `Nada coincide con "${busqueda}".` : 'Todavía no hay registros.'}</div>
        {:else}
          <div class="tabla-scroll" class:atenuada={cargando}>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  {#each tabla.columnas as [, titulo] (titulo)}
                    <th>{titulo}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each datos.filas as fila (fila.id)}
                  <tr class:error-fila={tablaId === 'creacion' && fila.prompt?.startsWith('error:')}>
                    <td class="id">{fila.id}</td>
                    {#each tabla.columnas as [campo, titulo, tipo] (titulo)}
                      <td class:largo={tipo === 'largo' || tipo === 'medio'} class:medio={tipo === 'medio'} class:estrellas={tipo === 'estrellas'} title={tipo === 'largo' || tipo === 'medio' ? fila[campo] ?? '' : undefined}>
                        {celda(fila[campo], tipo)}
                        {#if tablaId === 'creacion' && campo === 'prompt' && fila.promptMejorado}
                          <span class="mejorado"><strong>{nombreDelTexto(fila.mejora)}:</strong> {fila.promptMejorado}</span>
                        {/if}
                      </td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>

          <div class="pie">
            <span>{datos.total} {datos.total === 1 ? 'registro' : 'registros'}{busqueda ? ` con "${busqueda}"` : ''}</span>
            <div class="paginas">
              <button class="boton secundario" disabled={pagina <= 1 || cargando} onclick={() => irA(pagina - 1)}>← Anterior</button>
              <span>Página {pagina} de {paginas}</span>
              <button class="boton secundario" disabled={pagina >= paginas || cargando} onclick={() => irA(pagina + 1)}>Siguiente →</button>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </div>

  {#if editandoCuotas && tokens}
    <EditorCuotas
      cuentas={tokens.cuentas.filter(llevaContador)}
      leer={leerCuotaHf}
      guardar={guardarCuotaHf}
      cerrar={cerrarEditorCuotas}
    />
  {/if}
</main>

<style>
  :global(html),
  :global(body) {
    margin: 0;
    padding: 0;
  }

  main {
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial;
    background: linear-gradient(135deg, #0052cc 0%, #004999 50%, #003366 100%);
    min-height: 100vh;
    color: #333;
    display: flex;
    flex-direction: column;
  }

  .header-top {
    background: white;
    border-bottom: 3px solid #2563eb;
    padding: 0.3rem 2rem;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .header-left,
  .header-right {
    display: flex;
    align-items: center;
    gap: 1.2rem;
  }

  .logo {
    font-weight: bold;
    color: #333;
    font-size: 1.1rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    text-decoration: none;
    transition: color 0.3s ease;
  }

  .logo:hover {
    color: #2563eb;
  }

  .seccion {
    color: #2563eb;
    font-weight: 600;
    font-size: 0.95rem;
    border-left: 2px solid #e0e0e0;
    padding-left: 1.2rem;
  }

  .volver {
    color: #666;
    text-decoration: none;
    font-size: 0.9rem;
  }

  .volver:hover {
    color: #2563eb;
  }

  .contenido {
    width: 100%;
    max-width: 1500px;
    margin: 0 auto;
    padding: 1.5rem 2rem 3rem;
    box-sizing: border-box;
  }

  .aviso {
    background: #f8fafc;
    border-radius: 16px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
    max-width: 460px;
    margin: 4rem auto;
    padding: 2rem 2.5rem;
    text-align: center;
  }

  .aviso h2 {
    color: #0052cc;
    margin: 0 0 0.8rem;
  }

  .aviso p {
    color: #555;
    margin: 0 0 1.2rem;
    line-height: 1.5;
  }

  .resumen {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 1rem;
    margin-bottom: 1.2rem;
  }

  .dato {
    background: rgba(255, 255, 255, 0.12);
    border: 1px solid rgba(255, 255, 255, 0.25);
    border-radius: 12px;
    padding: 0.9rem 1rem;
    color: white;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .numero {
    font-size: 1.7rem;
    font-weight: 700;
    line-height: 1.1;
  }

  /* «12 de 100»: el tope va más chico que la cifra. */
  .numero .de {
    font-size: 1rem;
    font-weight: 600;
    opacity: 0.8;
  }

  .etiqueta {
    font-size: 0.8rem;
    opacity: 0.85;
  }

  .tarjeta {
    background: white;
    border-radius: 12px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
    overflow: hidden;
  }

  .barra {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    padding: 0.8rem 1rem;
    border-bottom: 1px solid #e5e7eb;
  }

  .pestanas {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .pestana {
    background: #f1f5f9;
    color: #475569;
    border: none;
    border-radius: 6px;
    padding: 0.5rem 0.9rem;
    font-size: 0.9rem;
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .pestana:hover {
    background: #e2e8f0;
  }

  .pestana.activa {
    background: linear-gradient(135deg, #0052cc 0%, #004999 100%);
    color: white;
  }

  .buscador,
  .acciones {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }

  .buscador input {
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 0.5rem 0.7rem;
    font-size: 0.9rem;
    width: 260px;
    max-width: 100%;
    color: #333;
    background: white;
  }

  .buscador input:focus {
    outline: 2px solid #4a90e2;
    outline-offset: 0;
    border-color: #4a90e2;
  }

  .boton {
    background: #4a90e2;
    color: white;
    border: 2px solid #4a90e2;
    padding: 0.4rem 0.9rem;
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.9rem;
    text-decoration: none;
    display: inline-block;
    transition: all 0.2s ease;
  }

  .boton:hover:not(:disabled) {
    background: #357abd;
    border-color: #357abd;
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

  .tabla-scroll {
    overflow-x: auto;
    transition: opacity 0.15s ease;
  }

  .tabla-scroll.atenuada {
    opacity: 0.5;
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
    padding: 0.6rem 0.7rem;
    border-bottom: 2px solid #e5e7eb;
    white-space: nowrap;
  }

  td {
    padding: 0.5rem 0.7rem;
    border-bottom: 1px solid #f1f5f9;
    white-space: nowrap;
    vertical-align: top;
    color: #333;
  }

  td.largo {
    white-space: normal;
    min-width: 220px;
    max-width: 420px;
    overflow-wrap: anywhere;
  }

  /* Texto que puede dar la vuelta pero casi siempre es corto (los personajes): su columna pide menos ancho. */
  td.largo.medio {
    min-width: 130px;
    max-width: 280px;
  }

  /* El prompt mejorado o traducido con el que se creó la imagen, bajo el que escribió la persona. */
  td.largo .mejorado {
    display: block;
    margin-top: 0.35rem;
    padding-top: 0.35rem;
    border-top: 1px dashed #cbd5e1;
    color: #475569;
    font-size: 0.8rem;
  }

  td.id {
    color: #94a3b8;
  }

  th.num,
  td.num {
    text-align: right;
  }

  td.alerta {
    color: #b91c1c;
    font-weight: 600;
  }

  .sub {
    display: block;
    color: #64748b;
    font-size: 0.78rem;
    margin-top: 0.15rem;
  }

  td code,
  .notas code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: #334155;
  }

  .marca {
    display: inline-block;
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
    font-size: 0.75rem;
    font-weight: 600;
  }

  code + .marca {
    margin-left: 0.3rem;
  }

  .marca.verde {
    background: #dcfce7;
    color: #166534;
  }

  .marca.rojo {
    background: #fee2e2;
    color: #b91c1c;
  }

  .marca.gris {
    background: #f1f5f9;
    color: #64748b;
  }

  .marca.ambar {
    background: #fef3c7;
    color: #92400e;
  }

  tr.apagada td {
    color: #94a3b8;
  }

  tfoot td {
    background: #f8fafc;
    font-weight: 600;
    border-top: 2px solid #e5e7eb;
    border-bottom: none;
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

  td.estrellas {
    color: #f59e0b;
  }

  tbody tr:hover {
    background: #f8fafc;
  }

  tr.error-fila td.largo {
    color: #b91c1c;
  }

  .vacio {
    padding: 3rem 1rem;
    text-align: center;
    color: #64748b;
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

  .paginas {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }

  @media (max-width: 700px) {
    .header-top {
      padding: 0.3rem 1rem;
    }
    .contenido {
      padding: 1rem;
    }
    .seccion,
    .volver {
      display: none;
    }
  }
</style>
