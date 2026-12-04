<script>
  // Medidor (gauge) de media luna: cuánto de un límite ya se usó.
  // El relleno lleva el estado (azul → ámbar → rojo) y la pista es un tono claro del mismo color;
  // los textos van siempre en tinta normal, y el estado se repite con icono y palabra.
  let {
    titulo,
    subtitulo = '',
    restante = null, // segundos que quedan; null = no hay contador
    limite = null, // segundos del límite
    imagenes = 0, // imágenes que todavía alcanza a dar lo que queda
    usos24h = null,
    nombreLimite = 'de recarga diaria',
    // Última recarga automática, ya en texto ("hoy 5:00 p.m."); null = el cron no ha anotado
    // ninguna; sin definir = no se muestra (el medidor del total).
    ultimaRecarga = undefined,
    recargaAtrasada = false
  } = $props()

  const ESTADOS = {
    ok: { etiqueta: 'Disponible', icono: 'fa-circle-check' },
    baja: { etiqueta: 'Por agotarse', icono: 'fa-triangle-exclamation' },
    agotada: { etiqueta: 'Agotada', icono: 'fa-circle-xmark' }
  }
  // A partir de aquí el medidor avisa que la cuota se está acabando.
  const UMBRAL_BAJA = 0.8

  // Con la recarga y el contador en 0 no hay proporción que dibujar: la cuenta no tiene cuota.
  const sinCuota = $derived(restante !== null && limite !== null && Math.max(limite, restante) <= 0)
  const hayDatos = $derived(restante !== null && limite !== null && !sinCuota)
  // Si el contador trae más que el límite conocido (cambió la recarga), el contador manda.
  const tope = $derived(hayDatos ? Math.max(limite, restante) : 0)
  const queda = $derived(hayDatos ? Math.max(0, restante) : 0)
  const usado = $derived(tope - queda)
  const fraccion = $derived(tope ? usado / tope : 0)
  const estado = $derived(!hayDatos ? 'sin-datos' : imagenes === 0 ? 'agotada' : fraccion >= UMBRAL_BAJA ? 'baja' : 'ok')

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
  const relleno = $derived(usado > 0 ? banda(Math.min(1, Math.max(fraccion, 0.01))) : null)

  const textoRecarga = $derived(
    ultimaRecarga === undefined
      ? ''
      : ultimaRecarga === null
        ? ' Sin recargas anotadas.'
        : recargaAtrasada
          ? ` Sin recargar desde ${ultimaRecarga}.`
          : ` Recargada ${ultimaRecarga}.`
  )

  const descripcion = $derived(
    (hayDatos
      ? `${titulo}: ${porcentaje} % usado. Quedan ${n(queda)} de ${n(tope)} segundos, unas ${n(imagenes)} imágenes. Estado: ${ESTADOS[estado].etiqueta}.`
      : sinCuota
        ? `${titulo}: sin cuota asignada.`
        : `${titulo}: sin contador de cuota.`) + textoRecarga
  )
</script>

<div class="medidor" data-estado={estado}>
  <div class="titulo">{titulo}</div>
  {#if subtitulo}<div class="subtitulo">{subtitulo}</div>{/if}

  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="arco" role="img" aria-label={descripcion} tabindex="0">
    <svg viewBox="0 0 200 120" aria-hidden="true">
      <path class="pista" d={pista} />
      {#if relleno}<path class="relleno" d={relleno} />{/if}
      {#if hayDatos}
        <text class="rotulo" x="100" y="62">Usado</text>
        <text class="cifra" x="100" y="96">{porcentaje}<tspan class="signo" dx="2">%</tspan></text>
        <text class="extremo" x="15" y="115">0</text>
        <text class="extremo" x="185" y="115">{n(tope)} s</text>
      {:else}
        <text class="rotulo" x="100" y="88">{sinCuota ? 'Sin cuota' : 'Sin contador'}</text>
      {/if}
    </svg>

    {#if hayDatos}
      <div class="globo" aria-hidden="true">
        <div class="globo-titulo">{titulo}</div>
        <div><strong>{n(usado)} s</strong> usados ({porcentaje} %)</div>
        <div><strong>{n(queda)} s</strong> restantes</div>
        <div><strong>{n(tope)} s</strong> {nombreLimite}</div>
        <div><strong>≈ {n(imagenes)}</strong> {imagenes === 1 ? 'imagen posible' : 'imágenes posibles'}</div>
      </div>
    {/if}
  </div>

  {#if hayDatos}
    <div class="estado"><i class="fa-solid {ESTADOS[estado].icono}" aria-hidden="true"></i> {ESTADOS[estado].etiqueta}</div>
    <!-- Dos mitades que no se parten: en una tarjeta angosta la línea se corta justo antes del ≈. -->
    <div class="linea"><span>Quedan <strong>{n(queda)} s</strong></span> <span>≈ {n(imagenes)} {imagenes === 1 ? 'imagen' : 'imágenes'}</span></div>
  {/if}
  {#if usos24h !== null}
    <div class="linea"><strong>{n(usos24h)}</strong> {usos24h === 1 ? 'uso' : 'usos'} en 24 h</div>
  {/if}
  {#if ultimaRecarga === null}
    <div class="linea">Sin recargas anotadas</div>
  {:else if ultimaRecarga !== undefined && recargaAtrasada}
    <!-- El aviso va con icono y palabras, no solo con color. -->
    <div class="linea atrasada"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Sin recargar desde <strong>{ultimaRecarga}</strong></div>
  {:else if ultimaRecarga !== undefined}
    <div class="linea">Recargada <strong>{ultimaRecarga}</strong></div>
  {/if}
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

  .arco {
    position: relative;
    max-width: 220px;
    margin: 0.5rem auto 0.2rem;
    border-radius: 8px;
    outline: none;
  }

  .arco:focus-visible {
    box-shadow: 0 0 0 2px #4a90e2;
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

  .arco:hover .relleno,
  .arco:focus-visible .relleno {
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

  .arco:hover .globo,
  .arco:focus-visible .globo {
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

  .linea span {
    white-space: nowrap;
  }

  /* Una cifra o una fecha no se parte en dos renglones. */
  .linea strong {
    color: var(--tinta);
    font-weight: 600;
    white-space: nowrap;
  }

  .linea.atrasada i {
    color: #fbb315;
    margin-right: 0.15rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .relleno,
    .globo {
      transition: none;
    }
  }
</style>
