<script>
  // Ficha de un usuario en /admin → «Usuarios»: lo que guarda su documento de Firestore (lo trae la
  // lista) y lo que anotó de él la bitácora del servidor (se pide al abrir). Solo lectura.
  import { onMount } from 'svelte'
  import { motivoFallo } from './banderas'
  import { nombreDelTexto } from './mejora'

  let {
    usuario, // la fila de la lista (ver aUsuario en usuarios.js)
    detalle, // async (uid) => { desde, actividad, generaciones, compras, oferta }
    umbrales, // async () => { ritmo, streak, explicit, esta_hora }: los umbrales de la oferta de compra
    cambiarExencion = null, // async (exento): solo viene en la ficha de quien tiene la sesión
    cambiarOferta = null, // async (poner): igual, para probar la compra
    ambienteCobro = null, // async () => 'prod' | 'dev': en qué Stripe cobra la página
    cerrar
  } = $props()

  let guardandoExencion = $state(false)
  let falloExencion = $state('')

  async function alternarExencion() {
    guardandoExencion = true
    falloExencion = ''
    try {
      await cambiarExencion(!usuario.exento)
    } catch (err) {
      console.error('No se pudo cambiar la exención de la oferta:', err)
      falloExencion = `No se guardó: ${motivoFallo(err)}.`
    } finally {
      guardandoExencion = false
    }
  }

  let guardandoOferta = $state(false)
  let falloOferta = $state('')
  // 'prod' | 'dev', para decir si la compra de prueba se cobraría de verdad. Vacío = no se pudo leer.
  let ambiente = $state('')

  async function alternarOferta() {
    guardandoOferta = true
    falloOferta = ''
    try {
      await cambiarOferta(!usuario.ofertaCompra)
    } catch (err) {
      console.error('No se pudo cambiar la oferta de prueba:', err)
      falloOferta = `No se guardó: ${motivoFallo(err)}.`
    } finally {
      guardandoOferta = false
    }
  }

  let fase = $state('cargando') // cargando | listo | error
  let motivo = $state('')
  let ficha = $state.raw(null)
  let caja = $state()
  // Los umbrales son un extra: si no llegan, los contadores salen sin su umbral.
  let limites = $state.raw(null)

  // Los contadores que la página compara con los umbrales después de cada imagen.
  const contadores = $derived(
    [
      ['ritmo', 'Ritmo', usuario.ritmo, 'por día'],
      ['streak', 'Racha', usuario.racha, ''],
      ['explicit', 'Prompts explícitos', usuario.explicitos, ''],
      ['esta_hora', 'Imágenes en una hora', usuario.estaHora, '']
    ].map(([campo, nombre, valor, unidad]) => {
      const umbral = limites?.[campo] ?? null
      return { campo, nombre, valor, unidad, umbral, alcanzado: umbral !== null && (valor ?? 0) >= umbral }
    })
  )

  const formatoFecha = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' })
  const formatoDia = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
  const fecha = (v) => (v === null || v === undefined || v === '' ? '—' : formatoFecha.format(new Date(v)))
  const cifra = (v) => (v === null || v === undefined ? '—' : v.toLocaleString('es-MX'))

  // El monto con su moneda: «100 MXN», «5.99 USD».
  const dinero = (c) =>
    c.monto === null ? '—' : `${c.monto.toLocaleString('es-MX', { minimumFractionDigits: Number.isInteger(c.monto) ? 0 : 2 })} ${c.moneda ?? ''}`.trim()

  const titulo = $derived(usuario.nombre ?? usuario.correo ?? 'Usuario')
  const ultimoClic = $derived(ficha?.compras.find((c) => c.accion === 'click_buy')?.createdAt ?? null)
  // Todo el documento, campo por campo y en orden alfabético.
  const campos = $derived(
    Object.entries(usuario.campos ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([campo, valor]) => [campo, comoTexto(valor)])
  )

  function comoTexto(valor) {
    if (valor === null || valor === undefined) return 'null'
    if (typeof valor?.toDate === 'function') return `${formatoFecha.format(valor.toDate())} (Timestamp)`
    if (typeof valor === 'object') {
      try {
        return JSON.stringify(valor)
      } catch {
        return String(valor)
      }
    }
    return String(valor)
  }

  async function cargar() {
    fase = 'cargando'
    try {
      ficha = await detalle(usuario.uid)
      fase = 'listo'
    } catch (err) {
      console.error('No se pudo leer la bitácora del usuario:', err)
      motivo = err?.message || 'error desconocido'
      fase = 'error'
    }
  }

  // Esc cierra, y Tab no se sale de la ficha.
  function teclas(evento) {
    if (evento.key === 'Escape') {
      evento.preventDefault()
      cerrar()
      return
    }
    if (evento.key !== 'Tab' || !caja) return
    const enfocables = [...caja.querySelectorAll('button:not(:disabled), summary')]
    if (enfocables.length === 0) return
    const primero = enfocables[0]
    const ultimo = enfocables[enfocables.length - 1]
    const actual = document.activeElement
    const fuera = actual === caja || !caja.contains(actual)
    if (evento.shiftKey && (fuera || actual === primero)) {
      evento.preventDefault()
      ultimo.focus()
    } else if (!evento.shiftKey && (fuera || actual === ultimo)) {
      evento.preventDefault()
      primero.focus()
    }
  }

  onMount(() => {
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    caja?.focus()
    cargar()
    umbrales?.()
      .then((u) => (limites = u))
      .catch((err) => console.error('No se pudieron leer los umbrales de la oferta:', err))
    if (cambiarOferta) {
      ambienteCobro?.()
        .then((a) => (ambiente = a))
        .catch((err) => console.error('No se pudo leer el ambiente de cobro:', err))
    }
    return () => {
      document.body.style.overflow = antes
    }
  })
</script>

<svelte:window onkeydown={teclas} />

<div class="fondo">
  <div class="caja" role="dialog" aria-modal="true" aria-labelledby="titulo-detalle-usuario" tabindex="-1" bind:this={caja}>
    <div class="cabecera">
      <div class="nombre">
        <h2 id="titulo-detalle-usuario">{titulo}</h2>
        {#if usuario.nombre && usuario.correo}<span class="correo">{usuario.correo}</span>{/if}
      </div>
      <button type="button" class="equis" onclick={cerrar} aria-label="Cerrar">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>

    <div class="cuerpo">
      <section>
        <h3>En Firestore</h3>
        <dl class="datos">
          <div><dt>Registro</dt><dd>{fecha(usuario.registro)}</dd></div>
          <div><dt>Último uso</dt><dd>{fecha(usuario.ultimoUso)}</dd></div>
          <div><dt>País</dt><dd>{usuario.pais ?? '—'}</dd></div>
          <div><dt>Créditos</dt><dd>{cifra(usuario.creditos)}</dd></div>
          <div><dt>Usos</dt><dd>{cifra(usuario.usos)}</dd></div>
          <div>
            <dt>Estado</dt>
            <dd>
              {#if usuario.ofertaCompra}<span class="marca ambar">Oferta de compra</span>{/if}
              {#if usuario.exento}<span class="marca azul">Exento de oferta</span>{/if}
              {#if usuario.lifetime}<span class="marca verde">Lifetime</span>{/if}
              {#if usuario.faceid}<span class="marca azul">FaceID</span>{/if}
              {#if !usuario.ofertaCompra && !usuario.exento && !usuario.lifetime && !usuario.faceid}—{/if}
            </dd>
          </div>
        </dl>
        <dl class="ids">
          <div><dt>uid</dt><dd><code>{usuario.uid}</code></dd></div>
          <div><dt>Documento</dt><dd><code>usuarios_ig/{usuario.id}</code></dd></div>
        </dl>
      </section>

      {#if usuario.compra}
        <section>
          <h3>Su compra</h3>
          <dl class="datos">
            <div><dt>Fecha</dt><dd>{fecha(usuario.compra.fecha)}</dd></div>
            <div>
              <dt>Monto</dt>
              <dd>
                {dinero(usuario.compra)}
                {#if usuario.compra.prueba}<span class="marca ambar">de prueba</span>{/if}
              </dd>
            </div>
          </dl>
          <dl class="ids">
            <div><dt>Pago</dt><dd><code>{usuario.compra.pago ?? '—'}</code></dd></div>
          </dl>
          <p class="nota">Con ese número se encuentra en el buscador de Stripe{usuario.compra.prueba ? ', en el entorno de pruebas' : ''}. Aquí no se ve si después se reembolsó.</p>
        </section>
      {:else if usuario.lifetime}
        <section>
          <h3>Su compra</h3>
          <p class="nota">Tiene Lifetime, pero su documento no trae los datos de la compra: se empezaron a guardar en diciembre de 2026. Búscala en Stripe por su correo.</p>
        </section>
      {/if}

      <section>
        <h3>Contadores de la oferta de compra</h3>
        <p class="nota">
          Los cuatro contadores de su documento que la página compara con los umbrales después de cada imagen. Con que alcance uno, queda marcado con la oferta.
        </p>
        <dl class="datos">
          {#each contadores as c (c.campo)}
            <div>
              <dt>{c.nombre}</dt>
              <dd>
                {cifra(c.valor)}{c.valor !== null && c.unidad ? ` ${c.unidad}` : ''}
                {#if c.alcanzado}<span class="marca ambar">alcanzado</span>{/if}
                {#if c.umbral !== null}<span class="sub">umbral: {cifra(c.umbral)}</span>{/if}
              </dd>
            </div>
          {/each}
        </dl>
        {#if cambiarExencion}
          <div class="exencion">
            <div>
              <strong id="titulo-exencion">Exentarme de la oferta (pruebas)</strong>
              <p id="nota-exencion">
                Esta es tu cuenta. Encendido, se te quita la marca de la oferta y la página deja de evaluarte los umbrales, así que puedes seguir generando.
                Apagado, vuelven a evaluarse desde tu siguiente imagen. Si tienes la app abierta en otra pestaña, no hace falta recargarla.
              </p>
              {#if falloExencion}<p class="falla" role="alert">{falloExencion}</p>{/if}
            </div>
            <button
              type="button"
              class="interruptor"
              role="switch"
              aria-checked={usuario.exento}
              aria-labelledby="titulo-exencion"
              aria-describedby="nota-exencion"
              disabled={guardandoExencion}
              onclick={alternarExencion}
            >
              <span class="riel" aria-hidden="true"><span class="perilla"></span></span>
              <span class="estado-interruptor">{guardandoExencion ? 'Guardando…' : usuario.exento ? 'Encendido' : 'Apagado'}</span>
            </button>
          </div>
        {/if}
        {#if cambiarOferta}
          <div class="exencion">
            <div>
              <strong>Probar la compra</strong>
              <div id="nota-oferta">
                <p>
                  {#if usuario.ofertaCompra}
                    Ya tienes la oferta puesta: en la página, escribe algo y pica «Crear», y sale la ventana de compra en vez de la imagen.
                  {:else}
                    Te pone la oferta sin esperar a los umbrales: en la página, tu siguiente «Crear» abre la ventana de compra en vez de generar.
                    {#if usuario.lifetime}También te quita Lifetime, para que puedas repetir la prueba.{/if}
                  {/if}
                </p>
                {#if ambiente === 'dev'}
                  <p>El cobro está en «Pruebas»: paga con la tarjeta 4242 4242 4242 4242, cualquier fecha futura y cualquier CVC. Al terminar, regrésalo a «Producción» en Banderas.</p>
                {:else if ambiente === 'prod'}
                  <p class="ojo">El cobro está en «Producción»: lo que pagues se cobra de verdad. Para probar sin dinero, cámbialo antes a «Pruebas» en Banderas.</p>
                {/if}
              </div>
              {#if falloOferta}<p class="falla" role="alert">{falloOferta}</p>{/if}
            </div>
            <button type="button" class="boton secundario fijo" aria-describedby="nota-oferta" disabled={guardandoOferta} onclick={alternarOferta}>
              {guardandoOferta ? 'Guardando…' : usuario.ofertaCompra ? 'Quitarme la oferta' : 'Ponerme la oferta'}
            </button>
          </div>
        {/if}
      </section>

      <section>
        <h3>En la bitácora del servidor</h3>
        {#if fase === 'cargando'}
          <p class="estado">Leyendo la bitácora…</p>
        {:else if fase === 'error'}
          <p class="estado">
            No se pudo leer la bitácora: {motivo}.
            <button type="button" class="boton secundario chico" onclick={cargar}>Reintentar</button>
          </p>
        {:else}
          {@const a = ficha.actividad}
          {#if ficha.desde}<p class="nota">Empieza el {formatoDia.format(new Date(ficha.desde))}: lo anterior no quedó anotado.</p>{/if}
          <dl class="datos">
            <div><dt>Imágenes</dt><dd>{cifra(a.generaciones)}</dd></div>
            <div><dt>Errores</dt><dd>{cifra(a.errores)}</dd></div>
            <div><dt>Primera vez</dt><dd>{fecha(a.primera)}</dd></div>
            <div><dt>Última imagen</dt><dd>{fecha(a.ultima)}</dd></div>
            <div><dt>Calificación media</dt><dd>{a.calificacion === null ? '—' : `${a.calificacion.toFixed(1)} ★`}</dd></div>
            <div><dt>FaceID</dt><dd>{cifra(a.faceid)}</dd></div>
            <div>
              <dt>Clics en comprar</dt>
              <dd>{cifra(a.clicsComprar)}{#if ultimoClic}<span class="sub">el último, {fecha(ultimoClic)}</span>{/if}</dd>
            </div>
            <div><dt>Cancelaciones</dt><dd>{cifra(a.cancelaciones)}</dd></div>
            <div>
              <dt>Oferta mostrada</dt>
              <dd>
                {fecha(ficha.oferta?.updatedAt)}
                {#if ficha.oferta?.triggerAction}<span class="sub">por {ficha.oferta.triggerAction}</span>{/if}
              </dd>
            </div>
          </dl>

          {#if ficha.generaciones.length}
            <h4>{ficha.generaciones.length === 1 ? 'Su imagen' : `Sus últimas ${ficha.generaciones.length} imágenes`}</h4>
            <div class="tabla-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Prompt</th>
                    <th>Estilos</th>
                    <th>Proveedor</th>
                    <th>★</th>
                  </tr>
                </thead>
                <tbody>
                  {#each ficha.generaciones as g (g.id)}
                    <tr class:error-fila={g.prompt?.startsWith('error:')}>
                      <td>{fecha(g.createdAt)}</td>
                      <td class="largo">
                        {g.prompt ?? '—'}
                        {#if g.promptMejorado}
                          <span class="mejorado"><strong>{nombreDelTexto(g.mejora)}:</strong> {g.promptMejorado}</span>
                        {/if}
                      </td>
                      <td class="largo">{g.estilo || '—'}</td>
                      <td>{g.proveedor ?? '—'}</td>
                      <td class="estrellas">{g.calificacion > 0 ? '★'.repeat(g.calificacion) : '—'}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="estado">No hay imágenes suyas en la bitácora.</p>
          {/if}
        {/if}
      </section>

      <details>
        <summary>Todo su documento en Firestore ({campos.length} campos)</summary>
        <dl class="crudo">
          {#each campos as [campo, valor] (campo)}
            <div><dt>{campo}</dt><dd>{valor}</dd></div>
          {/each}
        </dl>
      </details>
    </div>

    <div class="pie">
      <button type="button" class="boton secundario" onclick={cerrar}>Cerrar</button>
    </div>
  </div>
</div>

<style>
  /* Mismo lenguaje que los modales de la app: velo oscuro con desenfoque y caja blanca redondeada. */
  .fondo {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.6);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
    padding: 1rem;
    box-sizing: border-box;
  }

  .caja {
    background: rgba(255, 255, 255, 0.98);
    border: 1px solid rgba(255, 255, 255, 0.8);
    border-radius: 16px;
    box-shadow: 0 0 40px rgba(255, 255, 255, 0.95), 0 0 80px rgba(0, 82, 204, 0.4), 0 8px 32px rgba(0, 0, 0, 0.2);
    width: 100%;
    max-width: 880px;
    max-height: 100%;
    display: flex;
    flex-direction: column;
    color: #333;
    font-size: 0.9rem;
    overflow: hidden;
    outline: none;
  }

  .cabecera {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    padding: 1.2rem 1.5rem 0.8rem;
    border-bottom: 1px solid #e5e7eb;
  }

  .nombre {
    min-width: 0;
  }

  h2 {
    margin: 0;
    color: #0052cc;
    font-size: 1.3rem;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .correo {
    display: block;
    color: #64748b;
    font-size: 0.85rem;
    margin-top: 0.15rem;
    overflow-wrap: anywhere;
  }

  .equis {
    background: none;
    border: none;
    color: #64748b;
    font-size: 1.1rem;
    width: 2rem;
    height: 2rem;
    flex-shrink: 0;
    border-radius: 6px;
    cursor: pointer;
  }

  .equis:hover {
    background: #f1f5f9;
    color: #333;
  }

  .cuerpo {
    overflow-y: auto;
    padding: 0.4rem 1.5rem 1rem;
  }

  section + section,
  details {
    border-top: 1px solid #f1f5f9;
  }

  h3 {
    margin: 0.9rem 0 0.6rem;
    color: #475569;
    font-size: 0.8rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  h4 {
    margin: 1rem 0 0.4rem;
    color: #475569;
    font-size: 0.85rem;
    font-weight: 600;
  }

  .datos {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 0.7rem 1rem;
    margin: 0 0 0.9rem;
  }

  .ids {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin: 0 0 0.9rem;
  }

  .ids div {
    display: flex;
    gap: 0.6rem;
    align-items: baseline;
    min-width: 0;
  }

  dt {
    color: #64748b;
    font-size: 0.75rem;
    font-weight: 600;
  }

  dd {
    margin: 0.1rem 0 0;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .ids dt {
    flex: 0 0 5.5rem;
  }

  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: #334155;
    font-size: 0.82rem;
    overflow-wrap: anywhere;
  }

  .sub {
    display: block;
    color: #64748b;
    font-size: 0.75rem;
  }

  .nota {
    margin: 0 0 0.7rem;
    color: #64748b;
    font-size: 0.8rem;
  }

  .estado {
    margin: 0 0 0.9rem;
    color: #64748b;
  }

  .marca {
    display: inline-block;
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
    font-size: 0.75rem;
    font-weight: 600;
    margin: 0 0.25rem 0.2rem 0;
  }

  dd .marca {
    margin-left: 0.3rem;
  }

  .exencion {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    background: #f8fafc;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
    padding: 0.7rem 0.9rem;
    margin: 0 0 0.9rem;
  }

  .exencion p {
    margin: 0.2rem 0 0;
    color: #64748b;
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .exencion .falla {
    color: #b91c1c;
  }

  .exencion .ojo {
    color: #92400e;
  }

  /* El mismo interruptor de «Banderas». */
  .interruptor {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    flex-shrink: 0;
    background: none;
    border: none;
    border-radius: 999px;
    padding: 0.2rem;
    cursor: pointer;
    font: inherit;
    font-size: 0.85rem;
    color: #64748b;
  }

  .riel {
    position: relative;
    flex-shrink: 0;
    width: 42px;
    height: 24px;
    border-radius: 999px;
    background-color: #cbd5e1;
    transition: background-color 0.2s ease;
  }

  .perilla {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: white;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
    transition: transform 0.2s ease;
  }

  .interruptor[aria-checked='true'] .riel {
    background-color: #2563eb;
    background-image: linear-gradient(135deg, #2563eb 0%, #0052cc 100%);
  }

  .interruptor[aria-checked='true'] .perilla {
    transform: translateX(18px);
  }

  .interruptor[aria-checked='true'] .estado-interruptor {
    color: #0052cc;
    font-weight: 600;
  }

  .estado-interruptor {
    min-width: 5.6em;
    text-align: left;
  }

  .interruptor:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }

  .interruptor:disabled {
    cursor: default;
    opacity: 0.55;
  }

  @media (max-width: 520px) {
    .exencion {
      flex-direction: column;
      align-items: flex-start;
    }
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

  .tabla-scroll {
    overflow-x: auto;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
    margin-bottom: 0.9rem;
  }

  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 0.8rem;
  }

  th {
    text-align: left;
    background: #f8fafc;
    color: #475569;
    font-weight: 600;
    padding: 0.5rem 0.6rem;
    border-bottom: 2px solid #e5e7eb;
    white-space: nowrap;
  }

  td {
    padding: 0.45rem 0.6rem;
    border-bottom: 1px solid #f1f5f9;
    white-space: nowrap;
    vertical-align: top;
  }

  tbody tr:last-child td {
    border-bottom: none;
  }

  td.largo {
    white-space: normal;
    min-width: 180px;
    max-width: 340px;
    overflow-wrap: anywhere;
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

  td.estrellas {
    color: #f59e0b;
  }

  tr.error-fila td.largo {
    color: #b91c1c;
  }

  details {
    padding: 0.8rem 0 0.2rem;
  }

  summary {
    cursor: pointer;
    color: #2563eb;
    font-size: 0.85rem;
    font-weight: 600;
    width: fit-content;
    border-radius: 4px;
  }

  .crudo {
    margin: 0.7rem 0 0;
    display: grid;
    grid-template-columns: minmax(8rem, max-content) minmax(0, 1fr);
    font-size: 0.8rem;
  }

  .crudo div {
    display: contents;
  }

  .crudo dt,
  .crudo dd {
    padding: 0.3rem 0.6rem 0.3rem 0;
    border-bottom: 1px solid #f1f5f9;
    margin: 0;
  }

  .crudo dt {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: #475569;
    font-size: 0.78rem;
    font-weight: 400;
  }

  .crudo dd {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.78rem;
    color: #333;
  }

  .pie {
    display: flex;
    justify-content: flex-end;
    padding: 0.9rem 1.5rem 1.1rem;
    border-top: 1px solid #e5e7eb;
  }

  .boton {
    background: #4a90e2;
    color: white;
    border: 2px solid #4a90e2;
    padding: 0.45rem 1rem;
    border-radius: 6px;
    cursor: pointer;
    font: inherit;
    transition: all 0.2s ease;
  }

  .boton.secundario {
    background: white;
    color: #2563eb;
    border-color: #cbd5e1;
  }

  .boton.secundario:hover {
    background: #eff6ff;
    border-color: #4a90e2;
  }

  .boton.fijo {
    flex-shrink: 0;
  }

  .boton:disabled {
    cursor: default;
    opacity: 0.55;
  }

  .boton.chico {
    padding: 0.2rem 0.6rem;
    font-size: 0.8rem;
    margin-left: 0.4rem;
  }

  .equis:focus-visible,
  .boton:focus-visible,
  summary:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }

  @media (max-width: 520px) {
    .cabecera {
      padding: 1rem 1rem 0.7rem;
    }

    .cuerpo {
      padding: 0.3rem 1rem 0.9rem;
    }

    .pie {
      padding: 0.8rem 1rem 1rem;
    }

    .datos {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .crudo {
      grid-template-columns: minmax(0, 1fr);
    }

    .crudo dt {
      border-bottom: none;
      padding-bottom: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .boton {
      transition: none;
    }
  }
</style>
