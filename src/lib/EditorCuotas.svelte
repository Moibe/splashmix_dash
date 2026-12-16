<script>
  // Modal de /admin para fijar a mano la cuota de cada cuenta de Hugging Face:
  //   contador        → el estimado de los segundos que le quedan hoy (Firestore power/<cuenta>.segundos)
  //   recarga diaria  → el valor al que el cron de sulku_cuota regresa el contador cada día
  // Solo se escribe lo que se cambió: el contador se sigue moviendo mientras el modal está
  // abierto (cada imagen le resta), y guardar no debe pisarlo con un valor viejo.
  import { onMount } from 'svelte'
  import { cuotaDiariaDe } from './proveedores'

  let {
    cuentas = [], // las de GET /api/admin/tokens que llevan contador
    leer, // async (nombre) => { existe, segundos, recarga }
    guardar, // async (nombre, { segundos?, recarga? })
    cerrar // (huboCambios: boolean) => void
  } = $props()

  // Un día tiene 86,400 segundos: ninguna cuota diaria puede pasar de ahí.
  const MAXIMO = 86400
  const ESPERA_MS = 15000

  let fase = $state('cargando') // cargando | listo | error
  let filas = $state([])
  let guardando = $state(false)
  let mensaje = $state('')
  let huboCambios = false
  let caja = $state()

  const numero = (v) => v.toLocaleString('es-MX')

  function descripcionDe(c) {
    const partes = [c.turno ? `${c.turno}.º en la rotación` : c.tieneToken ? 'no rota' : 'sin token']
    if (c.hf?.pro) partes.push('PRO')
    return partes.join(' · ')
  }

  async function cargar() {
    fase = 'cargando'
    mensaje = ''
    try {
      const cuotas = await Promise.all(cuentas.map((c) => leer(c.nombre)))
      filas = cuentas.map((c, i) => {
        const cuota = cuotas[i]
        // Sin recarga guardada se enseña la que le toca por omisión; no se escribe si no se cambia.
        const recarga = String(cuota.recarga ?? cuotaDiariaDe(c.nombre, c.hf?.pro))
        const contador = cuota.segundos === null ? '' : String(cuota.segundos)
        return {
          nombre: c.nombre,
          descripcion: descripcionDe(c),
          existe: cuota.existe,
          contador,
          contadorInicial: contador,
          recarga,
          recargaInicial: recarga,
          recargaFijada: cuota.recarga !== null,
          errorContador: '',
          errorRecarga: ''
        }
      })
      fase = 'listo'
    } catch (err) {
      console.error('No se pudieron leer las cuotas:', err)
      fase = 'error'
    }
  }

  // Entero entre 0 y MAXIMO. Vacío solo se acepta donde se indique.
  function leerEntero(texto) {
    const limpio = String(texto ?? '').trim()
    if (limpio === '') return { vacio: true }
    if (!/^[0-9]+$/.test(limpio)) return { error: 'Solo números enteros' }
    const valor = Number(limpio)
    if (valor > MAXIMO) return { error: `Máximo ${numero(MAXIMO)}` }
    return { valor }
  }

  const cambioContador = (f) => f.contador.trim() !== f.contadorInicial
  const cambioRecarga = (f) => f.recarga.trim() !== f.recargaInicial
  const hayCambios = $derived(filas.some((f) => cambioContador(f) || cambioRecarga(f)))

  function llenar(fila) {
    const recarga = leerEntero(fila.recarga)
    if (recarga.valor === undefined) {
      fila.errorRecarga = recarga.error ?? 'Escribe la recarga'
      return
    }
    fila.contador = String(recarga.valor)
    fila.errorContador = ''
  }

  // Revisa todas las filas y devuelve lo que hay que escribir, o null si algo está mal.
  function pendientes() {
    const lista = []
    let valido = true
    for (const fila of filas) {
      fila.errorContador = ''
      fila.errorRecarga = ''
      const cambios = {}
      if (cambioContador(fila)) {
        const contador = leerEntero(fila.contador)
        if (contador.error || contador.vacio) {
          fila.errorContador = contador.error ?? 'Escribe un número'
          valido = false
        } else {
          cambios.segundos = contador.valor
        }
      }
      if (cambioRecarga(fila)) {
        const recarga = leerEntero(fila.recarga)
        if (recarga.error || recarga.vacio) {
          fila.errorRecarga = recarga.error ?? 'Escribe un número'
          valido = false
        } else {
          cambios.recarga = recarga.valor
        }
      }
      if (Object.keys(cambios).length) lista.push({ fila, cambios })
    }
    return valido ? lista : null
  }

  function conLimite(promesa) {
    let reloj
    const limite = new Promise((_, rechazar) => {
      reloj = setTimeout(() => rechazar(new Error('sin-respuesta')), ESPERA_MS)
    })
    return Promise.race([promesa, limite]).finally(() => clearTimeout(reloj))
  }

  function motivo(err) {
    if (err?.code === 'permission-denied') return 'Firestore no lo permitió'
    if (err?.message === 'sin-respuesta') return 'sin respuesta; puede aplicarse cuando vuelva la conexión'
    return err?.code || err?.message || 'error desconocido'
  }

  async function guardarTodo(evento) {
    evento.preventDefault()
    if (guardando) return
    mensaje = ''
    const lista = pendientes()
    if (!lista) {
      mensaje = 'Revisa las cifras marcadas.'
      return
    }
    if (lista.length === 0) return
    guardando = true
    const fallos = []
    for (const { fila, cambios } of lista) {
      try {
        await conLimite(guardar(fila.nombre, cambios))
        // Lo guardado deja de contar como cambio: un reintento solo manda lo que falló.
        if (cambios.segundos !== undefined) fila.contador = fila.contadorInicial = String(cambios.segundos)
        if (cambios.recarga !== undefined) {
          fila.recarga = fila.recargaInicial = String(cambios.recarga)
          fila.recargaFijada = true
        }
        fila.existe = true
        huboCambios = true
      } catch (err) {
        console.error(`No se pudo guardar la cuota de ${fila.nombre}:`, err)
        fallos.push(`${fila.nombre} (${motivo(err)})`)
      }
    }
    guardando = false
    if (fallos.length) {
      mensaje = `No se pudo guardar: ${fallos.join(', ')}.`
    } else {
      cerrar(true)
    }
  }

  function salir() {
    if (guardando) return
    cerrar(huboCambios)
  }

  // Esc cierra, y Tab no se sale del modal.
  function teclas(evento) {
    if (evento.key === 'Escape') {
      evento.preventDefault()
      salir()
      return
    }
    if (evento.key !== 'Tab' || !caja) return
    const enfocables = [...caja.querySelectorAll('button:not(:disabled), input:not(:disabled)')]
    if (enfocables.length === 0) return
    const primero = enfocables[0]
    const ultimo = enfocables[enfocables.length - 1]
    // "Fuera" incluye la propia caja, que es donde empieza el foco al abrir.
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
    // El foco va a la caja y no al primer campo: el lector de pantalla anuncia el diálogo
    // y en teléfono no salta el teclado al abrir.
    caja?.focus()
    cargar()
    return () => {
      document.body.style.overflow = antes
    }
  })
</script>

<svelte:window onkeydown={teclas} />

<div class="fondo">
  <div class="caja" role="dialog" aria-modal="true" aria-labelledby="titulo-editor-cuotas" tabindex="-1" bind:this={caja}>
    <div class="cabecera">
      <h2 id="titulo-editor-cuotas">Cuotas de las cuentas</h2>
      <button type="button" class="equis" onclick={salir} disabled={guardando} aria-label="Cerrar">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>

    {#if fase === 'cargando'}
      <p class="estado">Leyendo las cuotas…</p>
    {:else if fase === 'error'}
      <p class="estado">No se pudieron leer las cuotas de Firestore.</p>
      <div class="pie">
        <button type="button" class="boton secundario" onclick={salir}>Cerrar</button>
        <button type="button" class="boton" onclick={cargar}>Reintentar</button>
      </div>
    {:else}
      <form onsubmit={guardarTodo} novalidate>
        <p class="ayuda">
          <strong>Contador</strong>: los segundos que la app calcula que le quedan hoy a la cuenta. Solo decide con cuál se empieza: antes de
          generar se revisa la cuota que dice Hugging Face. <strong>Recarga diaria</strong>: el valor al que vuelve el contador una vez al día. Cambiar la recarga no mueve el contador hasta la siguiente recarga; con «Llenar» lo pones ya.
        </p>

        <div class="filas">
          <div class="fila encabezado" aria-hidden="true">
            <span>Cuenta</span>
            <span>Contador (s)</span>
            <span></span>
            <span>Recarga diaria (s)</span>
          </div>
          {#each filas as fila (fila.nombre)}
            <div class="fila">
              <div class="cuenta">
                <strong>{fila.nombre}</strong>
                <span>{fila.descripcion}</span>
              </div>
              <label class="campo">
                <span class="rotulo">Contador (s)</span>
                <input
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  bind:value={fila.contador}
                  oninput={() => (fila.errorContador = '')}
                  class:cambiado={cambioContador(fila)}
                  class:mal={fila.errorContador}
                  placeholder={fila.existe ? '' : 'sin contador'}
                  aria-label="Contador de {fila.nombre}, en segundos"
                  aria-invalid={fila.errorContador ? 'true' : undefined}
                  disabled={guardando}
                />
                {#if fila.errorContador}<span class="error">{fila.errorContador}</span>{/if}
              </label>
              <button
                type="button"
                class="llenar"
                onclick={() => llenar(fila)}
                disabled={guardando}
                title="Poner el contador en la recarga diaria"
                aria-label="Llenar el contador de {fila.nombre} con su recarga diaria"
              >
                <i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Llenar
              </button>
              <label class="campo">
                <span class="rotulo">Recarga diaria (s)</span>
                <input
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  bind:value={fila.recarga}
                  oninput={() => (fila.errorRecarga = '')}
                  class:cambiado={cambioRecarga(fila)}
                  class:mal={fila.errorRecarga}
                  aria-label="Recarga diaria de {fila.nombre}, en segundos"
                  aria-invalid={fila.errorRecarga ? 'true' : undefined}
                  disabled={guardando}
                />
                {#if fila.errorRecarga}
                  <span class="error">{fila.errorRecarga}</span>
                {:else if !fila.recargaFijada && !cambioRecarga(fila)}
                  <span class="nota">por omisión</span>
                {/if}
              </label>
            </div>
          {/each}
        </div>

        {#if mensaje}<p class="aviso" role="alert">{mensaje}</p>{/if}

        <div class="pie">
          <button type="button" class="boton secundario" onclick={salir} disabled={guardando}>Cancelar</button>
          <button type="submit" class="boton" disabled={!hayCambios || guardando}>{guardando ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      </form>
    {/if}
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
    max-width: 580px;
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
    align-items: center;
    gap: 1rem;
    padding: 1.2rem 1.5rem 0.4rem;
  }

  h2 {
    margin: 0;
    color: #0052cc;
    font-size: 1.3rem;
    font-weight: 700;
  }

  .equis {
    background: none;
    border: none;
    color: #64748b;
    font-size: 1.1rem;
    width: 2rem;
    height: 2rem;
    border-radius: 6px;
    cursor: pointer;
  }

  .equis:hover:not(:disabled) {
    background: #f1f5f9;
    color: #333;
  }

  form {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .ayuda {
    margin: 0;
    padding: 0.3rem 1.5rem 0.9rem;
    color: #64748b;
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .ayuda strong {
    color: #333;
    font-weight: 600;
  }

  .estado {
    margin: 0;
    padding: 1.5rem;
    color: #64748b;
    text-align: center;
  }

  .filas {
    overflow-y: auto;
    padding: 0 1.5rem;
    border-top: 1px solid #e5e7eb;
    border-bottom: 1px solid #e5e7eb;
  }

  .fila {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 7.5rem 4.75rem 7.5rem;
    column-gap: 0.6rem;
    align-items: start;
    /* El hueco de abajo es para la nota o el aviso de cada campo: así todas las filas miden igual. */
    padding: 0.55rem 0 1.15rem;
    border-bottom: 1px solid #f1f5f9;
  }

  .fila:last-child {
    border-bottom: none;
  }

  .fila.encabezado {
    color: #475569;
    font-size: 0.8rem;
    font-weight: 600;
    padding: 0.6rem 0 0.4rem;
    position: sticky;
    top: 0;
    background: rgba(255, 255, 255, 0.98);
    border-bottom: 2px solid #e5e7eb;
    z-index: 1;
  }

  /* Los rótulos de las dos columnas de cifras van a la derecha, como las cifras. */
  .fila.encabezado span:nth-child(2),
  .fila.encabezado span:nth-child(4) {
    text-align: right;
  }

  .cuenta {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding-top: 0.15rem;
  }

  .cuenta strong {
    overflow-wrap: anywhere;
  }

  .cuenta span {
    color: #64748b;
    font-size: 0.78rem;
  }

  .campo {
    display: flex;
    flex-direction: column;
    min-width: 0;
    position: relative;
  }

  /* En escritorio los rótulos van en el encabezado; en teléfono, sobre cada campo. */
  .rotulo {
    display: none;
    color: #475569;
    font-size: 0.75rem;
    font-weight: 600;
    margin-bottom: 0.2rem;
  }

  input {
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 0.45rem 0.6rem;
    font: inherit;
    font-variant-numeric: tabular-nums;
    text-align: right;
    width: 100%;
    box-sizing: border-box;
    color: #333;
    background: white;
  }

  input::placeholder {
    color: #94a3b8;
    font-size: 0.78rem;
  }

  input:focus {
    outline: 2px solid #4a90e2;
    outline-offset: 0;
    border-color: #4a90e2;
  }

  /* Lo que cambió se distingue por el borde y el fondo, no solo por el color. */
  input.cambiado {
    border-color: #2563eb;
    border-width: 2px;
    padding: calc(0.45rem - 1px) calc(0.6rem - 1px);
    background: #eff6ff;
    font-weight: 600;
  }

  input.mal {
    border-color: #dc3c3d;
    background: #fef2f2;
  }

  input:disabled {
    opacity: 0.6;
  }

  .error,
  .nota {
    position: absolute;
    top: 100%;
    right: 0;
    font-size: 0.72rem;
    line-height: 1.1rem;
    white-space: nowrap;
  }

  .error {
    color: #b91c1c;
  }

  .nota {
    color: #94a3b8;
  }

  .llenar {
    background: none;
    border: 1px solid transparent;
    color: #2563eb;
    font: inherit;
    font-size: 0.8rem;
    padding: 0.45rem 0.4rem;
    border-radius: 6px;
    cursor: pointer;
    white-space: nowrap;
    justify-self: center;
  }

  .llenar:hover:not(:disabled) {
    background: #eff6ff;
    border-color: #cbd5e1;
  }

  .llenar:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .aviso {
    margin: 0;
    padding: 0.7rem 1.5rem 0;
    color: #b91c1c;
    font-size: 0.85rem;
    line-height: 1.4;
  }

  .pie {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    padding: 1rem 1.5rem 1.2rem;
  }

  /* Los botones del admin. */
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

  .equis:focus-visible,
  .llenar:focus-visible,
  .boton:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }

  @media (max-width: 520px) {
    .cabecera {
      padding: 1rem 1rem 0.3rem;
    }

    .ayuda {
      padding: 0.3rem 1rem 0.8rem;
    }

    .filas {
      padding: 0 1rem;
    }

    .aviso {
      padding: 0.7rem 1rem 0;
    }

    .pie {
      padding: 0.9rem 1rem 1rem;
    }

    .fila.encabezado {
      display: none;
    }

    /* La cuenta arriba, a todo lo ancho, y debajo los dos campos con «Llenar» en medio. */
    .fila {
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      row-gap: 0.35rem;
      padding: 0.7rem 0 1.25rem;
    }

    .cuenta {
      grid-column: 1 / -1;
      flex-direction: row;
      align-items: baseline;
      gap: 0.5rem;
      padding-top: 0;
    }

    .rotulo {
      display: block;
    }

    .llenar {
      align-self: end;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .boton {
      transition: none;
    }
  }
</style>
