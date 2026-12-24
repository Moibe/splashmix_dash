<script>
  // Panel de /admin → «Banderas»: un control por cada bandera de banderas.js. Lee los valores al
  // montarse y guarda cada cambio en cuanto se hace; las que traen `confirmar` piden confirmación
  // antes de ir a una opción que tenga su texto ahí. Si Firestore no acepta un cambio, el control
  // regresa a como estaba y dice por qué.
  import { onMount } from 'svelte'
  import Confirmacion from './Confirmacion.svelte'
  import { GRUPOS, dondeVive, motivoFallo, numeroValido, reglaNumero } from './banderas'

  let {
    leer, // async () => las banderas, cada una con { valor, fijada, errorLectura? }
    guardar, // async (bandera, valor); las del servidor devuelven cómo quedó su ruta
    ocupado = $bindable(false) // true mientras lee o guarda, para no recargarlo a medias
  } = $props()

  // Cuánto se queda a la vista el «Guardado».
  const GUARDADO_MS = 2500

  let fase = $state('cargando') // cargando | listo | error
  let motivo = $state('')
  let banderas = $state([])
  // Por bandera: { tipo: 'guardando' | 'guardado' | 'error', texto? }
  let estados = $state({})
  let porConfirmar = $state(null) // { bandera, valor }
  // Lo escrito en cada bandera numérica; se guarda con su botón, no al teclear.
  let borradores = $state({})
  // El control que abrió la confirmación, para regresarle el foco al cerrarla.
  let origenConfirmacion = null

  const clave = (b) => `${b.documento}-${b.campo}`
  const guardando = $derived(Object.values(estados).some((e) => e.tipo === 'guardando'))

  $effect(() => {
    ocupado = fase === 'cargando' || guardando
  })

  async function cargar() {
    fase = 'cargando'
    try {
      banderas = await leer()
      borradores = Object.fromEntries(banderas.filter((b) => b.tipo === 'numero').map((b) => [clave(b), String(b.valor)]))
      fase = 'listo'
    } catch (err) {
      console.error('No se pudieron leer las banderas:', err)
      motivo = motivoFallo(err)
      fase = 'error'
    }
  }

  onMount(cargar)

  function pedir(bandera, valor) {
    if (valor === bandera.valor || estados[clave(bandera)]?.tipo === 'guardando') return
    if (bandera.confirmar?.[valor]) {
      origenConfirmacion = document.activeElement
      porConfirmar = { bandera, valor }
    } else {
      aplicar(bandera, valor)
    }
  }

  function cerrarConfirmacion(confirmado) {
    const { bandera, valor } = porConfirmar
    porConfirmar = null
    if (confirmado) aplicar(bandera, valor)
    origenConfirmacion?.focus()
    origenConfirmacion = null
  }

  function textoFallo(err) {
    // Sin respuesta, el cambio pudo quedarse en camino y llegar después.
    if (err?.message === 'sin-respuesta') {
      return `No se confirmó: ${motivoFallo(err)}. Pulsa «Actualizar» para ver cómo quedó.`
    }
    return `No se guardó: ${motivoFallo(err)}.`
  }

  async function aplicar(bandera, valor) {
    const k = clave(bandera)
    const antes = bandera.valor
    // Se ve el cambio de una vez; si Firestore no lo acepta, se regresa.
    bandera.valor = valor
    estados[k] = { tipo: 'guardando' }
    try {
      const respuesta = await guardar(bandera, valor)
      bandera.fijada = true
      // Las del servidor contestan cómo quedó todo lo de su ruta: se refrescan los detalles de esa
      // ruta («Hoy van…», lo de la conexión), que dependen de lo que se acaba de guardar.
      if (bandera.origen === 'servidor' && respuesta) {
        for (const otra of banderas) {
          if (otra.origen === 'servidor' && otra.ruta === bandera.ruta) otra.detalle = otra.desdeServidor(respuesta).detalle
        }
      }
      // Una acción no se queda encendida: se puede volver a pedir.
      if (bandera.tipo === 'accion') bandera.valor = false
      estados[k] = { tipo: 'guardado' }
      setTimeout(() => {
        if (estados[k]?.tipo === 'guardado') delete estados[k]
      }, GUARDADO_MS)
    } catch (err) {
      console.error(`No se guardó la bandera ${k}:`, err)
      bandera.valor = antes
      estados[k] = { tipo: 'error', texto: textoFallo(err) }
    }
  }

  const numeroDe = (b) => Number(String(borradores[clave(b)] ?? '').trim().replace(',', '.'))
  const cambioNumero = (b) => String(borradores[clave(b)] ?? '').trim() !== '' && numeroDe(b) !== b.valor

  function guardarNumero(evento, bandera) {
    evento.preventDefault()
    const n = String(borradores[clave(bandera)] ?? '').trim() === '' ? NaN : numeroDe(bandera)
    if (!numeroValido(bandera, n)) {
      estados[clave(bandera)] = { tipo: 'error', texto: reglaNumero(bandera) }
      return
    }
    borradores[clave(bandera)] = String(n)
    pedir(bandera, n)
  }

  const opcionDe = (bandera, valor) => bandera.opciones?.find((o) => o.valor === valor)
</script>

<div class="panel">
  {#if fase === 'cargando'}
    <div class="vacio">Cargando…</div>
  {:else if fase === 'error'}
    <div class="vacio">
      <p>No se pudieron leer las banderas: {motivo}.</p>
      <button type="button" class="boton secundario" onclick={cargar}>Reintentar</button>
    </div>
  {:else}
    {#each GRUPOS as grupo (grupo.id)}
      {@const delGrupo = banderas.filter((b) => b.grupo === grupo.id)}
      {#if delGrupo.length > 0}
        <section class="grupo" aria-labelledby="grupo-{grupo.id}">
          <header>
            <h3 id="grupo-{grupo.id}">{grupo.titulo}</h3>
            <p>{grupo.nota}</p>
          </header>
          {#each delGrupo as b (clave(b))}
            {@const estado = estados[clave(b)]}
            {@const marca = opcionDe(b, b.valor)?.marca}
            <div class="fila">
              <div class="texto">
                <div class="encabezado">
                  <span class="titulo" id="titulo-{clave(b)}">{b.titulo}</span>
                  {#if marca}<span class="marca ambar">{marca}</span>{/if}
                  {#if !b.fijada && !b.errorLectura}<span class="marca gris">por omisión</span>{/if}
                </div>
                <p class="descripcion" id="descripcion-{clave(b)}">{b.descripcion}</p>
                {#if b.detalle}<p class="detalle">{b.detalle}</p>{/if}
                <code class="ruta">{dondeVive(b)}</code>
                {#if b.errorLectura}
                  <p class="falla">No se pudo leer: {b.errorLectura}.</p>
                {/if}
                {#if estado?.tipo === 'error'}
                  <p class="falla" role="alert">{estado.texto}</p>
                {/if}
              </div>
              <div class="control">
                {#if b.tipo === 'numero'}
                  <form class="numero" onsubmit={(e) => guardarNumero(e, b)} novalidate>
                    <input
                      type="text"
                      inputmode={b.decimales ? 'decimal' : 'numeric'}
                      autocomplete="off"
                      bind:value={borradores[clave(b)]}
                      oninput={() => estado?.tipo === 'error' && delete estados[clave(b)]}
                      class:cambiado={cambioNumero(b)}
                      aria-labelledby="titulo-{clave(b)}"
                      aria-describedby="descripcion-{clave(b)}"
                      disabled={Boolean(b.errorLectura) || estado?.tipo === 'guardando'}
                    />
                    <button type="submit" class="boton" disabled={Boolean(b.errorLectura) || !cambioNumero(b) || estado?.tipo === 'guardando'}>Guardar</button>
                  </form>
                {:else if b.tipo === 'opcion'}
                  <div class="segmentos" role="group" aria-labelledby="titulo-{clave(b)}" aria-describedby="descripcion-{clave(b)}">
                    {#each b.opciones as o (o.valor)}
                      <button
                        type="button"
                        class="segmento"
                        class:activo={b.valor === o.valor}
                        aria-pressed={b.valor === o.valor}
                        disabled={Boolean(b.errorLectura) || estado?.tipo === 'guardando'}
                        onclick={() => pedir(b, o.valor)}
                      >{o.etiqueta}</button>
                    {/each}
                  </div>
                {:else if b.tipo === 'accion'}
                  <button
                    type="button"
                    class="boton"
                    aria-describedby="descripcion-{clave(b)}"
                    disabled={Boolean(b.errorLectura) || estado?.tipo === 'guardando'}
                    onclick={() => pedir(b, true)}
                  >{b.etiqueta}</button>
                {:else}
                  <button
                    type="button"
                    class="interruptor"
                    role="switch"
                    aria-checked={b.valor}
                    aria-labelledby="titulo-{clave(b)}"
                    aria-describedby="descripcion-{clave(b)}"
                    disabled={Boolean(b.errorLectura) || estado?.tipo === 'guardando'}
                    onclick={() => pedir(b, !b.valor)}
                  >
                    <span class="riel" aria-hidden="true"><span class="perilla"></span></span>
                    <span class="estado">{b.valor ? 'Encendido' : 'Apagado'}</span>
                  </button>
                {/if}
                <span class="guardado" class:ok={estado?.tipo === 'guardado'} aria-live="polite">
                  {#if estado?.tipo === 'guardando'}{b.tipo === 'accion' ? 'Un momento…' : 'Guardando…'}{:else if estado?.tipo === 'guardado'}{b.tipo === 'accion' ? '✓ Hecho' : '✓ Guardado'}{/if}
                </span>
              </div>
            </div>
          {/each}
        </section>
      {/if}
    {/each}
  {/if}
</div>

{#if porConfirmar}
  {@const etiqueta =
    opcionDe(porConfirmar.bandera, porConfirmar.valor)?.etiqueta ??
    (porConfirmar.valor === true ? 'Encendido' : porConfirmar.valor === false ? 'Apagado' : String(porConfirmar.valor))}
  <Confirmacion
    titulo={`${porConfirmar.bandera.titulo}: ¿cambiar a «${etiqueta}»?`}
    texto={porConfirmar.bandera.confirmar[porConfirmar.valor]}
    textoConfirmar={`Sí, cambiar a ${etiqueta}`}
    alConfirmar={() => cerrarConfirmacion(true)}
    alCancelar={() => cerrarConfirmacion(false)}
  />
{/if}

<style>
  .numero {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }

  .numero input {
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 0.4rem 0.55rem;
    font: inherit;
    font-variant-numeric: tabular-nums;
    text-align: right;
    width: 5rem;
    box-sizing: border-box;
    color: #333;
    background: white;
  }

  .numero input:focus {
    outline: 2px solid #4a90e2;
    outline-offset: 0;
    border-color: #4a90e2;
  }

  /* Lo escrito y sin guardar se distingue por el borde y el fondo, no solo por el color. */
  .numero input.cambiado {
    border-color: #2563eb;
    border-width: 2px;
    padding: calc(0.4rem - 1px) calc(0.55rem - 1px);
    background: #eff6ff;
    font-weight: 600;
  }

  .numero input:disabled {
    opacity: 0.6;
  }

  .numero .boton:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .numero .boton:disabled:hover {
    background: white;
    border-color: #cbd5e1;
  }

  .grupo + .grupo {
    border-top: 1px solid #e5e7eb;
  }

  .grupo header {
    padding: 1rem 1rem 0.2rem;
  }

  h3 {
    margin: 0;
    color: #0052cc;
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .grupo header p {
    margin: 0.25rem 0 0;
    color: #64748b;
    font-size: 0.82rem;
    line-height: 1.45;
    max-width: 760px;
  }

  .fila {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1.5rem;
    padding: 0.85rem 1rem;
  }

  .fila + .fila {
    border-top: 1px solid #f1f5f9;
  }

  .texto {
    min-width: 0;
    max-width: 760px;
  }

  .encabezado {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .titulo {
    color: #1e293b;
    font-weight: 600;
    font-size: 0.92rem;
  }

  .descripcion {
    margin: 0.25rem 0 0;
    color: #475569;
    font-size: 0.85rem;
    line-height: 1.45;
  }

  /* Cómo va la bandera ahora (p. ej., las imágenes gratis de hoy). */
  .detalle {
    margin: 0.4rem 0 0;
    padding: 0.35rem 0.6rem;
    background: #f1f5f9;
    border-radius: 6px;
    color: #334155;
    font-size: 0.82rem;
    line-height: 1.45;
    font-variant-numeric: tabular-nums;
  }

  .ruta {
    display: inline-block;
    margin-top: 0.3rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.75rem;
    color: #94a3b8;
  }

  .falla {
    margin: 0.4rem 0 0;
    color: #b91c1c;
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .control {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.3rem;
    flex-shrink: 0;
  }

  /* Interruptor sí/no: riel con perilla y, al lado, el estado en palabras. */
  .interruptor {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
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

  /* Color sólido debajo del degradado: así la transición va de gris a azul sin pasar por transparente. */
  .interruptor[aria-checked='true'] .riel {
    background-color: #2563eb;
    background-image: linear-gradient(135deg, #2563eb 0%, #0052cc 100%);
  }

  .interruptor[aria-checked='true'] .perilla {
    transform: translateX(18px);
  }

  .interruptor[aria-checked='true'] .estado {
    color: #0052cc;
    font-weight: 600;
  }

  .interruptor:hover:not(:disabled) .riel {
    box-shadow: 0 0 0 4px rgba(74, 144, 226, 0.15);
  }

  .estado {
    min-width: 5.6em;
    text-align: left;
  }

  /* Opciones: segmentos como las pestañas de arriba. */
  .segmentos {
    display: inline-flex;
    gap: 3px;
    padding: 3px;
    background: #f1f5f9;
    border-radius: 8px;
  }

  .segmento {
    background: none;
    border: none;
    border-radius: 6px;
    padding: 0.4rem 0.85rem;
    cursor: pointer;
    font: inherit;
    font-size: 0.85rem;
    color: #475569;
    transition: all 0.2s ease;
  }

  .segmento:hover:not(:disabled):not(.activo) {
    background: #e2e8f0;
  }

  .segmento.activo {
    background: linear-gradient(135deg, #0052cc 0%, #004999 100%);
    color: white;
    box-shadow: 0 1px 4px rgba(0, 82, 204, 0.35);
  }

  .interruptor:focus-visible,
  .segmento:focus-visible,
  .boton:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }

  .interruptor:disabled,
  .segmento:disabled {
    cursor: default;
    opacity: 0.55;
  }

  .guardado {
    min-height: 1.1em;
    font-size: 0.78rem;
    color: #64748b;
  }

  .guardado.ok {
    color: #166534;
  }

  .marca {
    display: inline-block;
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .marca.gris {
    background: #f1f5f9;
    color: #64748b;
  }

  .marca.ambar {
    background: #fef3c7;
    color: #92400e;
  }

  .vacio {
    padding: 3rem 1rem;
    text-align: center;
    color: #64748b;
  }

  .vacio p {
    margin: 0 0 1rem;
  }

  .boton {
    background: white;
    color: #2563eb;
    border: 2px solid #cbd5e1;
    padding: 0.4rem 0.9rem;
    border-radius: 6px;
    cursor: pointer;
    font: inherit;
    font-size: 0.9rem;
    transition: all 0.2s ease;
  }

  .boton:hover {
    background: #eff6ff;
    border-color: #4a90e2;
  }

  @media (max-width: 700px) {
    .fila {
      flex-direction: column;
      gap: 0.6rem;
    }

    .control {
      align-items: flex-start;
    }
  }
</style>
