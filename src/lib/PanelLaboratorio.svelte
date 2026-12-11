<script>
  // Pestaña «Laboratorio» de /admin: las casillas de InstantID, cada una un Space con su modelo base.
  // Aquí se ve qué modelo tiene cargado cada una y se le pone otro: el servidor cambia la variable
  // BASE_MODEL del Space, que se reinicia solo y baja el modelo nuevo (tarda unos minutos).
  import { onMount } from 'svelte'

  let { leer, aplicar, reiniciar, ocupado = $bindable(false) } = $props()

  // Probados el 2026-12-11: SDXL, públicos y en formato diffusers. Se puede escribir cualquier otro.
  const SUGERIDOS = [
    ['RunDiffusion/Juggernaut-XL-v9', 'Juggernaut XL v9 · fotorrealista, buena piel y luz'],
    ['SG161222/RealVisXL_V5.0', 'RealVisXL V5.0 · fotorrealista'],
    ['SG161222/RealVisXL_V4.0', 'RealVisXL V4.0 · retratos más naturales'],
    ['misri/zavychromaxl_v80', 'ZavyChroma XL v8 · entre foto y arte, color intenso'],
    ['Lykon/dreamshaper-xl-1-0', 'DreamShaper XL 1.0 · versátil, semirrealista'],
    ['stabilityai/stable-diffusion-xl-base-1.0', 'SDXL base 1.0 · sin afinar, como control'],
    ['cagliostrolab/animagine-xl-4.0', 'Animagine XL 4.0 · anime'],
    ['wangqixun/YamerMIX_v8', 'YamerMIX v8 · el de producción']
  ]

  const ARRANCANDO = new Set(['BUILDING', 'APP_STARTING', 'RUNNING_BUILDING', 'RUNNING_APP_STARTING'])
  // Mientras alguna casilla está cambiando de modelo, se vuelve a preguntar cada 15 s (hasta 20 min).
  const CADA = 15_000
  const MAX_VUELTAS = 80

  let datos = $state(null)
  let falloCarga = $state('')
  let escrito = $state({})
  let enviando = $state(null)
  let avisos = $state({})
  let reloj = null
  let vueltas = 0
  let vivo = true

  const cambiando = (c) => Boolean(c.pedido && c.cargado && c.pedido.modelo !== c.cargado.modelo)

  function enCurso(c) {
    if (!c.existe) return false
    return ARRANCANDO.has(c.etapa) || cambiando(c) || (c.etapa === 'RUNNING' && !c.cargado)
  }

  function etiqueta(c) {
    if (!c.existe) return ['No existe', 'gris']
    if (!c.etapa) return ['Sin datos', 'gris']
    if (c.etapa.endsWith('ERROR')) return ['Falló al arrancar', 'rojo']
    if (ARRANCANDO.has(c.etapa) || cambiando(c)) return ['Reiniciando', 'ambar']
    if (c.etapa === 'RUNNING') return ['Lista', 'verde']
    if (c.etapa === 'SLEEPING') return ['Dormida', 'gris']
    if (c.etapa === 'PAUSED' || c.etapa === 'STOPPED') return ['Pausada', 'gris']
    return [c.etapa, 'gris']
  }

  const conVariante = (m) => (m ? `${m.modelo}${m.variante ? ` · ${m.variante}` : ''}` : '—')

  async function cargar() {
    clearTimeout(reloj)
    try {
      const respuesta = await leer()
      if (!vivo) return
      datos = respuesta
      falloCarga = ''
    } catch (err) {
      if (!vivo) return
      falloCarga = err?.message || 'No se pudo cargar'
    }
    if (datos?.casillas.some(enCurso) && vueltas++ < MAX_VUELTAS) reloj = setTimeout(cargar, CADA)
  }

  onMount(() => {
    cargar()
    return () => {
      vivo = false
      clearTimeout(reloj)
    }
  })

  async function cambiar(c) {
    const modelo = (escrito[c.casilla] ?? '').trim()
    if (!modelo || enviando !== null) return
    enviando = c.casilla
    ocupado = true
    avisos[c.casilla] = null
    try {
      const r = await aplicar(c.casilla, modelo)
      avisos[c.casilla] = {
        tipo: 'ok',
        texto: r.reinicia
          ? `Se reinicia con ${conVariante(r)}. Tarda unos minutos en bajar el modelo; esta fila se actualiza sola.`
          : `${r.modelo} ya era su modelo: no hizo falta reiniciar.`
      }
      escrito[c.casilla] = ''
      vueltas = 0
      await cargar()
    } catch (err) {
      avisos[c.casilla] = { tipo: 'error', texto: err?.message || 'No se pudo cambiar el modelo' }
    } finally {
      enviando = null
      ocupado = false
    }
  }

  async function reiniciarCasilla(c) {
    if (enviando !== null) return
    enviando = c.casilla
    ocupado = true
    avisos[c.casilla] = null
    try {
      await reiniciar(c.casilla)
      avisos[c.casilla] = { tipo: 'ok', texto: 'Reiniciando: vuelve a bajar su modelo, tarda unos minutos.' }
      vueltas = 0
      // Hugging Face tarda un momento en marcarla como reiniciando.
      setTimeout(() => vivo && cargar(), 4000)
    } catch (err) {
      avisos[c.casilla] = { tipo: 'error', texto: err?.message || 'No se pudo reiniciar' }
    } finally {
      enviando = null
      ocupado = false
    }
  }
</script>

{#if !datos && !falloCarga}
  <div class="vacio">Consultando las casillas…</div>
{:else if !datos}
  <div class="vacio">
    <p>{falloCarga}</p>
    <button class="boton secundario" onclick={cargar}>Reintentar</button>
  </div>
{:else}
  {#if !datos.tieneToken}
    <p class="sin-token">
      Falta <code>HF_LAB_TOKEN</code> en el <code>.env</code> del servidor: se ve cómo está cada casilla, pero no se
      les puede cambiar el modelo. Es un token Fine-grained de Hugging Face con permiso de escritura solo sobre estas casillas.
    </p>
  {/if}
  {#if datos.casillas.length === 0}
    <div class="vacio">No hay casillas: <code>FACEID_LAB_SPACES</code> está vacío.</div>
  {/if}
  {#each datos.casillas as c (c.space)}
    {@const [texto, color] = etiqueta(c)}
    <div class="fila">
      <div class="texto">
        <div class="encabezado">
          <span class="titulo">Lab {c.casilla}</span>
          <span class="marca {color}">{texto}</span>
        </div>
        <a class="ruta" href="https://huggingface.co/spaces/{c.space}" target="_blank" rel="noopener noreferrer">{c.space}</a>
        {#if !c.existe}
          <p class="descripcion">
            Todavía no existe. Duplica <code>Moibe/InstantID2-Models</code> con este nombre (público, ZeroGPU) y dale acceso
            a <code>HF_LAB_TOKEN</code>.
          </p>
        {:else}
          {#if c.cargado}
            <p class="descripcion">Modelo cargado: <strong>{conVariante(c.cargado)}</strong></p>
          {:else if c.pedido && !ARRANCANDO.has(c.etapa)}
            <p class="descripcion">
              Modelo: <strong>{conVariante(c.pedido)}</strong>
              {#if c.etapa === 'SLEEPING'}<span class="nota">(se despierta al pedirle una imagen)</span>{/if}
            </p>
          {:else if !c.pedido}
            <p class="descripcion">Modelo: <span class="nota">no responde todavía</span></p>
          {/if}
          {#if c.pedido && (cambiando(c) || (!c.cargado && ARRANCANDO.has(c.etapa)))}
            <p class="detalle">Cargando {conVariante(c.pedido)}…</p>
          {/if}
          {#if c.falla}
            <details class="falla">
              <summary>Qué dijo Hugging Face</summary>
              <pre>{c.falla}</pre>
            </details>
          {/if}
        {/if}
        {#if avisos[c.casilla]}
          <p class="aviso" class:error={avisos[c.casilla].tipo === 'error'}>{avisos[c.casilla].texto}</p>
        {/if}
      </div>
      <div class="control">
        <form class="cambiar" onsubmit={(e) => { e.preventDefault(); cambiar(c) }}>
          <input
            list="modelos-sdxl"
            placeholder="usuario/repo de un modelo SDXL"
            aria-label="Modelo nuevo para Lab {c.casilla}"
            bind:value={escrito[c.casilla]}
            disabled={!datos.tieneToken || !c.existe || enviando !== null}
          />
          <button
            type="submit"
            class="boton"
            disabled={!datos.tieneToken || !c.existe || enviando !== null || !(escrito[c.casilla] ?? '').trim()}
          >
            {enviando === c.casilla ? 'Aplicando…' : 'Aplicar'}
          </button>
        </form>
        <button
          class="boton secundario"
          onclick={() => reiniciarCasilla(c)}
          disabled={!datos.tieneToken || !c.existe || enviando !== null}
        >
          Reiniciar
        </button>
      </div>
    </div>
  {/each}
  <datalist id="modelos-sdxl">
    {#each SUGERIDOS as [modelo, nota] (modelo)}
      <option value={modelo}>{nota}</option>
    {/each}
  </datalist>
{/if}

<style>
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
    max-width: 640px;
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

  .ruta {
    display: inline-block;
    margin-top: 0.2rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.75rem;
    color: #64748b;
  }

  .ruta:hover {
    color: #2563eb;
  }

  .descripcion {
    margin: 0.35rem 0 0;
    color: #475569;
    font-size: 0.85rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .descripcion strong {
    color: #1e293b;
  }

  .nota {
    color: #94a3b8;
  }

  .detalle {
    margin: 0.4rem 0 0;
    padding: 0.35rem 0.6rem;
    background: #fef3c7;
    border-radius: 6px;
    color: #92400e;
    font-size: 0.82rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .falla {
    margin: 0.4rem 0 0;
    color: #b91c1c;
    font-size: 0.82rem;
  }

  .falla summary {
    cursor: pointer;
  }

  .falla pre {
    margin: 0.3rem 0 0;
    padding: 0.5rem 0.6rem;
    background: #fef2f2;
    border-radius: 6px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 0.75rem;
    max-height: 12rem;
    overflow: auto;
  }

  .aviso {
    margin: 0.4rem 0 0;
    color: #166534;
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .aviso.error {
    color: #b91c1c;
  }

  .sin-token {
    margin: 0;
    padding: 0.75rem 1rem;
    background: #fef3c7;
    color: #92400e;
    font-size: 0.85rem;
    line-height: 1.45;
    border-bottom: 1px solid #fde68a;
  }

  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.85em;
  }

  .control {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.4rem;
    flex-shrink: 0;
  }

  .cambiar {
    display: flex;
    gap: 0.4rem;
  }

  .cambiar input {
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 0.4rem 0.55rem;
    font: inherit;
    font-size: 0.88rem;
    width: 19rem;
    box-sizing: border-box;
    color: #333;
    background: white;
  }

  .cambiar input:focus {
    outline: 2px solid #4a90e2;
    outline-offset: 0;
    border-color: #4a90e2;
  }

  .cambiar input:disabled {
    opacity: 0.6;
  }

  .marca {
    display: inline-block;
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
    font-size: 0.75rem;
    font-weight: 600;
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

  .boton {
    background: #4a90e2;
    color: white;
    border: 2px solid #4a90e2;
    padding: 0.4rem 0.9rem;
    border-radius: 6px;
    cursor: pointer;
    font: inherit;
    font-size: 0.9rem;
    white-space: nowrap;
    transition: all 0.2s ease;
  }

  .boton:hover:not(:disabled) {
    background: #2563eb;
    border-color: #2563eb;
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

  .boton:focus-visible,
  .cambiar input:focus-visible {
    outline: 2px solid #2563eb;
    outline-offset: 2px;
  }

  .vacio {
    padding: 3rem 1rem;
    text-align: center;
    color: #64748b;
  }

  .vacio p {
    margin: 0 0 0.8rem;
  }

  @media (max-width: 860px) {
    .fila {
      flex-direction: column;
      gap: 0.7rem;
    }

    .control {
      align-items: stretch;
      width: 100%;
    }

    .cambiar input {
      width: auto;
      flex: 1;
      min-width: 0;
    }
  }
</style>
