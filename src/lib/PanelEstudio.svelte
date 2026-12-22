<script>
  // Panel de /admin → «Estudio»: junta, de todas las personas, lo que sirve para estudiar qué lleva a
  // una venta, y lo entrega en archivos CSV. No lee nada hasta que se le pide: preparar el estudio lee
  // todos los usuarios de Firestore.
  import { aCsv, armarEstudio, descargar } from './estudio'
  import { motivoFallo } from './banderas'

  let { ocupado = $bindable(false) } = $props()

  let fase = $state('espera') // espera | armando | listo | error
  let motivo = $state('')
  let leidos = $state(0)
  let estudio = $state.raw(null)

  $effect(() => {
    ocupado = fase === 'armando'
  })

  const RESULTADOS = [
    { id: 'compro', titulo: 'Compraron', nota: 'Tienen el acceso para siempre' },
    { id: 'clic_en_comprar_sin_pagar', titulo: 'Clic en comprar, sin pagar', nota: 'Fueron a Stripe y no terminaron' },
    { id: 'vio_la_oferta_sin_clic', titulo: 'Vieron la oferta, sin clic', nota: 'Les salió la oferta y no dieron clic' },
    { id: 'con_cuenta_sin_oferta', titulo: 'Con cuenta, sin oferta', nota: 'Entraron con Google y no han llegado a un umbral' },
    { id: 'sin_cuenta', titulo: 'Sin cuenta', nota: 'Crearon imágenes gratis y no entraron con Google' }
  ]
  const cifra = (n) => (n ?? 0).toLocaleString('es-MX')
  const hoy = () => new Date().toISOString().slice(0, 10)

  async function preparar() {
    fase = 'armando'
    leidos = 0
    try {
      estudio = await armarEstudio((n) => (leidos = n))
      fase = 'listo'
    } catch (err) {
      console.error('No se pudo armar el estudio:', err)
      motivo = motivoFallo(err)
      fase = 'error'
    }
  }

  const bajarPersonas = () => descargar(`splashmix-personas-${hoy()}.csv`, aCsv(estudio.personas))
  const bajarMomentos = () => descargar(`splashmix-momentos-${hoy()}.csv`, aCsv(estudio.momentos))
  const bajarBanderas = () => descargar(`splashmix-banderas-${hoy()}.csv`, aCsv(estudio.banderas.map((b) => ({ fecha: b.fecha, bandera: b.clave, valor: b.valor }))))
</script>

<div class="panel">
  <section class="inicio">
    <h2>Estudio de ventas</h2>
    <p>
      Una fila por cada persona que ha usado Splashmix, con hasta dónde llegó (compró, dio clic en comprar, vio la oferta, tiene cuenta, o
      solo creó gratis) y todo lo que se le midió: sus contadores, sus imágenes, la oferta, el precio que vio y las banderas que estaban
      prendidas. Sirve para dárselo a una IA y preguntarle qué distingue a quien compra.
    </p>
    <button type="button" class="boton" onclick={preparar} disabled={fase === 'armando'}>
      {fase === 'armando' ? `Leyendo… ${cifra(leidos)} usuarios` : fase === 'listo' ? 'Volver a preparar' : 'Preparar el estudio'}
    </button>
    {#if fase === 'error'}
      <p class="falla" role="alert">No se pudo armar: {motivo}.</p>
    {/if}
  </section>

  {#if fase === 'listo' && estudio}
    <section class="resumen" aria-label="Cuántas personas hay de cada resultado">
      {#each RESULTADOS as r (r.id)}
        <div class="tarjeta" class:venta={r.id === 'compro'}>
          <div class="cuenta">{cifra(estudio.cuenta[r.id])}</div>
          <div class="titulo">{r.titulo}</div>
          <div class="nota">{r.nota}</div>
        </div>
      {/each}
    </section>

    <section class="archivos">
      <div class="archivo">
        <div>
          <strong>Personas</strong>
          <span>{cifra(estudio.personas.length)} filas · una por persona. Es el archivo principal.</span>
        </div>
        <button type="button" class="boton" onclick={bajarPersonas}>Descargar CSV</button>
      </div>
      <div class="archivo">
        <div>
          <strong>Momentos del embudo</strong>
          <span>{cifra(estudio.momentos.length)} filas · cada vez que a alguien se le mostró la oferta, dio clic en comprar o la cerró, con la foto de ese instante.</span>
        </div>
        <button type="button" class="boton secundario" onclick={bajarMomentos} disabled={estudio.momentos.length === 0}>Descargar CSV</button>
      </div>
      <div class="archivo">
        <div>
          <strong>Historial de banderas</strong>
          <span>{cifra(estudio.banderas.length)} filas · cada cambio de una bandera, con su fecha.</span>
        </div>
        <button type="button" class="boton secundario" onclick={bajarBanderas} disabled={estudio.banderas.length === 0}>Descargar CSV</button>
      </div>
    </section>
  {/if}

  <div class="notas">
    <p><strong>Qué trae cada persona</strong>: su resultado; país y fechas; créditos, usos, ritmo, racha, explícitos y «en una hora»; cuántas imágenes creó y de qué tipo; Face ID; cuándo y por qué le salió la oferta, cuántas veces la vio, la cerró o dio clic; su compra (fecha, monto, moneda); y las banderas. No trae nombres ni correos: solo el uid.</p>
    <p><strong>Las banderas de cada fila</strong> son las del momento que mejor explica su resultado: el clic en comprar o la última oferta que vio (columna <code>foto_de</code>). Si no tiene ninguno, salen del historial, a la fecha de su compra o de su último uso.</p>
    <p><strong>Desde cuándo</strong>: los momentos y el historial de banderas se guardan desde el 22 de diciembre de 2026. Lo anterior sale con esas columnas vacías. El historial anota un cambio cuando se guarda en «Banderas».</p>
    <p>Preparar el estudio lee todos los usuarios de Firestore (cada uno cuenta como una lectura).</p>
  </div>
</div>

<style>
  .inicio {
    padding: 1.1rem 1rem 1.2rem;
  }

  h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    color: #333;
  }

  .inicio p {
    margin: 0.3rem 0 0.9rem;
    max-width: 760px;
    color: #64748b;
    font-size: 0.85rem;
    line-height: 1.5;
  }

  .inicio .falla {
    margin: 0.7rem 0 0;
    color: #b91c1c;
  }

  .resumen {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 0.8rem;
    padding: 0 1rem 1rem;
  }

  .tarjeta {
    border: 1px solid #e5e7eb;
    border-radius: 12px;
    padding: 0.8rem 0.9rem;
    background: white;
  }

  .tarjeta.venta {
    border-color: #86efac;
    background: #f0fdf4;
  }

  .cuenta {
    font-size: 1.7rem;
    font-weight: 600;
    color: #333;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }

  .titulo {
    margin-top: 0.25rem;
    font-size: 0.88rem;
    font-weight: 600;
    color: #333;
  }

  .nota {
    margin-top: 0.1rem;
    font-size: 0.78rem;
    color: #64748b;
    line-height: 1.4;
  }

  .archivos {
    border-top: 1px solid #e5e7eb;
  }

  .archivo {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    padding: 0.8rem 1rem;
    border-bottom: 1px solid #f1f5f9;
  }

  .archivo strong {
    display: block;
    font-size: 0.9rem;
    color: #333;
  }

  .archivo span {
    display: block;
    margin-top: 0.1rem;
    font-size: 0.8rem;
    color: #64748b;
    line-height: 1.4;
  }

  .archivo .boton {
    flex: none;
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

  .boton:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }

  @media (max-width: 560px) {
    .archivo {
      flex-direction: column;
      align-items: flex-start;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .boton {
      transition: none;
    }
  }
</style>
