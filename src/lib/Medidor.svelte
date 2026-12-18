<script>
  // Medidor de cuánto de un límite ya se usó: media luna (gauge) o, con forma="barra", una barra
  // horizontal a todo lo ancho (la del total, para que no se confunda con las de cada cuenta).
  // El relleno lleva el estado (azul → ámbar → rojo) y la pista es un tono claro del mismo color;
  // los textos van siempre en tinta normal, y el estado se repite con icono y palabra.
  let {
    forma = 'arco', // 'arco' | 'barra'
    titulo,
    subtitulo = '',
    restante = null, // segundos que quedan; null = no se sabe
    limite = null, // segundos del límite
    agotada = false, // lo que queda ya no alcanza para nada
    usos24h = null,
    vuelve = null, // cuándo se reinicia, ya en texto ("hoy 8:40 p.m.")
    creditos = 0, // segundos que se cobraron de créditos prepagados
    aviso = '' // por qué no se sabe lo que queda
  } = $props()

  const ESTADOS = {
    ok: { etiqueta: 'Disponible', icono: 'fa-circle-check' },
    baja: { etiqueta: 'Por agotarse', icono: 'fa-triangle-exclamation' },
    agotada: { etiqueta: 'Agotada', icono: 'fa-circle-xmark' }
  }
  // A partir de aquí el medidor avisa que la cuota se está acabando.
  const UMBRAL_BAJA = 0.8

  const hayDatos = $derived(restante !== null && limite !== null)
  const tope = $derived(hayDatos ? Math.max(limite, restante) : 0)
  const queda = $derived(hayDatos ? Math.max(0, restante) : 0)
  const usado = $derived(tope - queda)
  const fraccion = $derived(tope ? usado / tope : 0)
  const estado = $derived(!hayDatos ? 'sin-datos' : agotada ? 'agotada' : fraccion >= UMBRAL_BAJA ? 'baja' : 'ok')

  const porcentaje = $derived.by(() => {
    const p = Math.round(fraccion * 100)
    if (p === 0 && usado > 0) return '<1'
    if (p === 100 && queda > 0) return '>99'
    return String(p)
  })

  const n = (v) => Math.round(v).toLocaleString('es-MX')

  // Geometría: media luna con centro (100,100), de 0 % a la izquierda a 100 % a la derecha.
  const CX = 100
  const CY = 100
  const R_EXT = 92
  const R_INT = 78
  const ESQUINA = 4

  function punto(radio, t) {
    const angulo = Math.PI * (1 - t)
    return `${(CX + radio * Math.cos(angulo)).toFixed(2)} ${(CY - radio * Math.sin(angulo)).toFixed(2)}`
  }

  // Banda de 0 a p: recta en el arranque y con las esquinas del extremo redondeadas, salvo
  // cuando es tan corta que no caben o cuando llega al final (ahí tapa la pista completa).
  function banda(p) {
    const dExt = ESQUINA / R_EXT / Math.PI
    const dInt = ESQUINA / R_INT / Math.PI
    const inicio = `M ${punto(R_EXT, 0)} A ${R_EXT} ${R_EXT} 0 0 1`
    const regreso = `A ${R_INT} ${R_INT} 0 0 0 ${punto(R_INT, 0)} Z`
    if (p >= 0.999 || p < 2.5 * dInt) {
      return `${inicio} ${punto(R_EXT, p)} L ${punto(R_INT, p)} ${regreso}`
    }
    return [
      `${inicio} ${punto(R_EXT, p - dExt)}`,
      `Q ${punto(R_EXT, p)} ${punto(R_EXT - ESQUINA, p)}`,
      `L ${punto(R_INT + ESQUINA, p)}`,
      `Q ${punto(R_INT, p)} ${punto(R_INT, p - dInt)}`,
      regreso
    ].join(' ')
  }

  const pista = banda(1)
  // Un uso mínimo se dibuja como una astilla visible (1 %) para que no parezca intacto.
  const visible = $derived(Math.min(1, Math.max(fraccion, 0.01)))
  const relleno = $derived(usado > 0 ? banda(visible) : null)

  const descripcion = $derived(
    hayDatos
      ? `${titulo}: ${porcentaje} % usado. Quedan ${n(queda)} de ${n(tope)} segundos. Estado: ${ESTADOS[estado].etiqueta}.`
      : `${titulo}: no se sabe cuánta cuota le queda.`
  )
</script>

{#snippet globo()}
  {#if hayDatos}
    <div class="globo" aria-hidden="true">
      <div class="globo-titulo">{titulo}</div>
      <div><strong>{n(usado)} s</strong> usados ({porcentaje} %)</div>
      <div><strong>{n(queda)} s</strong> restantes</div>
      <div><strong>{n(tope)} s</strong> de cuota al día</div>
    </div>
  {/if}
{/snippet}

<div class="medidor" class:barra={forma === 'barra'} data-estado={estado}>
  {#if forma === 'barra'}
    <div class="cabeza">
      <div>
        <div class="titulo">{titulo}</div>
        {#if subtitulo}<div class="subtitulo">{subtitulo}</div>{/if}
      </div>
      {#if hayDatos}
        <div class="cifra-barra">{porcentaje}<span class="signo">%</span> <span class="rotulo">usado</span></div>
      {/if}
    </div>

    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="grafica tira" role="img" aria-label={descripcion} tabindex="0">
      <div class="pista-barra">
        {#if usado > 0}<div class="relleno-barra" style:width="{visible * 100}%"></div>{/if}
      </div>
      <div class="escala">
        {#if hayDatos}
          <span>0</span><span>{n(tope)} s</span>
        {:else}
          <span>Sin lectura</span>
        {/if}
      </div>
      {@render globo()}
    </div>
  {:else}
    <div class="titulo">{titulo}</div>
    {#if subtitulo}<div class="subtitulo">{subtitulo}</div>{/if}

    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="grafica arco" role="img" aria-label={descripcion} tabindex="0">
      <svg viewBox="0 0 200 120" aria-hidden="true">
        <path class="pista" d={pista} />
        {#if relleno}<path class="relleno" d={relleno} />{/if}
        {#if hayDatos}
          <text class="rotulo" x="100" y="62">Usado</text>
          <text class="cifra" x="100" y="96">{porcentaje}<tspan class="signo" dx="2">%</tspan></text>
          <text class="extremo" x="15" y="115">0</text>
          <text class="extremo" x="185" y="115">{n(tope)} s</text>
        {:else}
          <text class="rotulo" x="100" y="88">Sin lectura</text>
        {/if}
      </svg>
      {@render globo()}
    </div>
  {/if}

  <div class="pie">
    {#if hayDatos}
      <div class="estado"><i class="fa-solid {ESTADOS[estado].icono}" aria-hidden="true"></i> {ESTADOS[estado].etiqueta}</div>
      <div class="linea">Quedan <strong>{n(queda)} s</strong></div>
    {/if}
    {#if usos24h !== null}
      <div class="linea"><strong>{n(usos24h)}</strong> {usos24h === 1 ? 'uso' : 'usos'} en 24 h</div>
    {/if}
    {#if vuelve}
      <div class="linea">Se reinicia <strong>{vuelve}</strong></div>
    {/if}
    <!-- Los avisos van con icono y palabras, no solo con color. -->
    {#if creditos > 0}
      <div class="linea alerta"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Gastó <strong>{n(creditos)} s</strong> de créditos</div>
    {/if}
    {#if aviso}
      <div class="linea alerta"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> {aviso}</div>
    {/if}
  </div>
</div>

<style>
  .medidor {
    /* Tintas del sitio; los textos nunca usan el color del relleno. */
    --tinta: #333333;
    --tinta-2: #64748b;
    --relleno: #2563eb;
    --pista: #dbeafe;

    border: 1px solid #e5e7eb;
    border-radius: 12px;
    padding: 0.9rem 1rem 1rem;
    text-align: center;
    color: var(--tinta);
    background: white;
    min-width: 0;
  }

  /* Estados: colores reservados, siempre acompañados de icono y palabra. */
  .medidor[data-estado='baja'] {
    --relleno: #fbb315;
    --pista: #fef3c7;
  }

  .medidor[data-estado='agotada'] {
    --relleno: #dc3c3d;
    --pista: #fee2e2;
  }

  .medidor[data-estado='sin-datos'] {
    --pista: #e5e7eb;
  }

  .titulo {
    font-weight: 600;
    font-size: 0.95rem;
    overflow-wrap: anywhere;
  }

  .subtitulo {
    color: var(--tinta-2);
    font-size: 0.78rem;
    margin-top: 0.1rem;
    overflow-wrap: anywhere;
  }

  .grafica {
    position: relative;
    border-radius: 8px;
    outline: none;
  }

  .grafica:focus-visible {
    box-shadow: 0 0 0 2px #4a90e2;
  }

  .arco {
    max-width: 220px;
    margin: 0.5rem auto 0.2rem;
  }

  /* --- Forma de barra: tarjeta a todo lo ancho, alineada a la izquierda. --- */
  .medidor.barra {
    text-align: left;
    padding: 0.9rem 1.1rem 0.95rem;
  }

  .cabeza {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 1rem;
  }

  .cifra-barra {
    font-size: 1.9rem;
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
  }

  .cifra-barra .signo {
    font-size: 1.05rem;
    margin-left: 0.1rem;
    color: var(--tinta-2);
  }

  .cifra-barra .rotulo {
    font-size: 0.78rem;
    font-weight: 400;
    margin-left: 0.2rem;
    color: var(--tinta-2);
  }

  .tira {
    margin: 0.65rem 0 0.15rem;
    padding: 2px 0;
  }

  .pista-barra {
    height: 14px;
    border-radius: 4px;
    background: var(--pista);
    overflow: hidden;
  }

  /* Arranca recta desde el cero; el extremo del dato va redondeado. */
  .relleno-barra {
    height: 100%;
    border-radius: 0 4px 4px 0;
    background: var(--relleno);
    transition: filter 0.15s ease;
  }

  .escala {
    display: flex;
    justify-content: space-between;
    margin-top: 0.3rem;
    color: var(--tinta-2);
    font-size: 0.72rem;
  }

  /* El estado y las cifras van en un renglón (se acomodan en varios si no caben). */
  .barra .pie {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 1.4rem;
    margin-top: 0.35rem;
  }

  .barra .pie > * {
    margin-top: 0;
  }

  svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }

  .pista {
    fill: var(--pista);
  }

  .relleno {
    fill: var(--relleno);
    transition: filter 0.15s ease;
  }

  .grafica:hover .relleno,
  .grafica:focus-visible .relleno,
  .grafica:hover .relleno-barra,
  .grafica:focus-visible .relleno-barra {
    filter: brightness(1.12);
  }

  text {
    text-anchor: middle;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial;
  }

  .rotulo {
    fill: var(--tinta-2);
    font-size: 12px;
  }

  .cifra {
    fill: var(--tinta);
    font-size: 34px;
    font-weight: 600;
  }

  .signo {
    font-size: 18px;
    font-weight: 500;
    fill: var(--tinta-2);
  }

  .extremo {
    fill: var(--tinta-2);
    font-size: 11px;
  }

  .globo {
    position: absolute;
    left: 50%;
    bottom: calc(100% - 4px);
    transform: translateX(-50%);
    background: #1e293b;
    color: #e2e8f0;
    border-radius: 8px;
    padding: 0.5rem 0.7rem;
    font-size: 0.78rem;
    line-height: 1.5;
    text-align: left;
    white-space: nowrap;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
    opacity: 0;
    visibility: hidden;
    transition: opacity 0.12s ease;
    pointer-events: none;
    z-index: 5;
  }

  /* El globo tapa el título de la tarjeta, así que lo repite. */
  .globo-titulo {
    color: #94a3b8;
    font-size: 0.72rem;
    margin-bottom: 0.1rem;
  }

  .globo strong {
    color: white;
    font-weight: 600;
  }

  .grafica:hover .globo,
  .grafica:focus-visible .globo {
    opacity: 1;
    visibility: visible;
  }

  .estado {
    font-size: 0.88rem;
    font-weight: 600;
    margin-top: 0.2rem;
  }

  .estado i {
    color: var(--relleno);
    margin-right: 0.25rem;
  }

  .linea {
    color: var(--tinta-2);
    font-size: 0.82rem;
    margin-top: 0.2rem;
  }

  /* Una cifra o una fecha no se parte en dos renglones. */
  .linea strong {
    color: var(--tinta);
    font-weight: 600;
    white-space: nowrap;
  }

  .linea.alerta i {
    color: #fbb315;
    margin-right: 0.15rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .relleno,
    .relleno-barra,
    .globo {
      transition: none;
    }
  }
</style>
