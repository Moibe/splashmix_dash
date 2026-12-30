<script>
  // Barra de cuánto de un límite ya se usó: una tarjeta a todo lo ancho (la del total) o, con
  // forma="renglon", un solo renglón con lo mismo, para poner varias en lista (las de cada cuenta).
  // El relleno lleva el estado (azul → ámbar → rojo) y la pista es un tono claro del mismo color;
  // los textos van siempre en tinta normal, y el estado se repite con icono y palabra.
  let {
    forma = 'tarjeta', // 'tarjeta' | 'renglon'
    titulo,
    subtitulo = '', // en el renglón va antes del título
    marca = '', // etiqueta corta junto al título ("PRO")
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

  // Un uso mínimo se dibuja como una astilla visible (1 %) para que no parezca intacto.
  const visible = $derived(Math.min(1, Math.max(fraccion, 0.01)))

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

{#snippet tira(conEscala)}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="grafica" role="img" aria-label={descripcion} tabindex="0">
    <div class="pista">
      {#if usado > 0}<div class="relleno" style:width="{visible * 100}%"></div>{/if}
    </div>
    {#if conEscala}
      <div class="escala">
        {#if hayDatos}
          <span>0</span><span>{n(tope)} s</span>
        {:else}
          <span>Sin lectura</span>
        {/if}
      </div>
    {/if}
    {@render globo()}
  </div>
{/snippet}

{#snippet cifra()}
  <div class="cifra">
    {#if hayDatos}{porcentaje}<span class="signo">%</span> <span class="rotulo">usado</span>{/if}
  </div>
{/snippet}

<div class="medidor {forma}" data-estado={estado}>
  {#if forma === 'renglon'}
    <div class="titulo">
      {#if subtitulo}<span class="subtitulo">{subtitulo}</span>{/if}
      {titulo}
      {#if marca}<span class="marca">{marca}</span>{/if}
    </div>
    {@render tira(false)}
    {@render cifra()}
  {:else}
    <div class="cabeza">
      <div>
        <div class="titulo">{titulo}</div>
        {#if subtitulo}<div class="subtitulo">{subtitulo}</div>{/if}
      </div>
      {@render cifra()}
    </div>
    {@render tira(true)}
  {/if}

  <div class="pie">
    {#if hayDatos}
      <div class="estado"><i class="fa-solid {ESTADOS[estado].icono}" aria-hidden="true"></i> {ESTADOS[estado].etiqueta}</div>
      <div class="linea queda">Quedan <strong>{n(queda)}{forma === 'renglon' ? '' : ' s'}</strong>{#if forma === 'renglon'}&nbsp;de {n(tope)} s{/if}</div>
    {:else if forma === 'renglon'}
      <div class="estado sin-lectura"><i class="fa-solid fa-circle-question" aria-hidden="true"></i> Sin lectura</div>
    {/if}
    {#if usos24h !== null}
      <div class="linea usos"><strong>{n(usos24h)}</strong> {usos24h === 1 ? 'uso' : 'usos'} en 24 h</div>
    {/if}
    {#if vuelve}
      <div class="linea vuelve">Se reinicia <strong>{vuelve}</strong></div>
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

    color: var(--tinta);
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
  }

  .marca {
    margin-left: 0.25rem;
    padding: 0.05rem 0.35rem;
    border-radius: 4px;
    background: #f1f5f9;
    color: #475569;
    font-size: 0.68rem;
    vertical-align: 1px;
  }

  .cifra {
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .signo,
  .rotulo {
    color: var(--tinta-2);
  }

  .signo {
    margin-left: 0.1rem;
  }

  .rotulo {
    font-size: 0.78rem;
    font-weight: 400;
    margin-left: 0.2rem;
  }

  .grafica {
    position: relative;
    padding: 2px 0;
    border-radius: 8px;
    outline: none;
  }

  .grafica:focus-visible {
    box-shadow: 0 0 0 2px #4a90e2;
  }

  .pista {
    height: 14px;
    border-radius: 4px;
    background: var(--pista);
    overflow: hidden;
  }

  /* Arranca recta desde el cero; el extremo del dato va redondeado. */
  .relleno {
    height: 100%;
    border-radius: 0 4px 4px 0;
    background: var(--relleno);
    transition: filter 0.15s ease;
  }

  .grafica:hover .relleno,
  .grafica:focus-visible .relleno {
    filter: brightness(1.12);
  }

  .escala {
    display: flex;
    justify-content: space-between;
    margin-top: 0.3rem;
    color: var(--tinta-2);
    font-size: 0.72rem;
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
  }

  .estado i {
    color: var(--relleno);
    margin-right: 0.25rem;
  }

  .linea {
    color: var(--tinta-2);
    font-size: 0.82rem;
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

  /* --- Tarjeta a todo lo ancho. --- */
  .tarjeta {
    border: 1px solid #e5e7eb;
    border-radius: 12px;
    padding: 0.9rem 1.1rem 0.95rem;
    background: white;
  }

  .cabeza {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 1rem;
  }

  .tarjeta .cifra {
    font-size: 1.9rem;
  }

  .tarjeta .signo {
    font-size: 1.05rem;
  }

  .tarjeta .grafica {
    margin: 0.65rem 0 0.15rem;
  }

  /* El estado y las cifras van en un renglón (se acomodan en varios si no caben). */
  .pie {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 1.4rem;
  }

  .tarjeta .pie {
    margin-top: 0.35rem;
  }

  /* --- Renglón: columnas de ancho fijo, para que las cifras de la lista queden una bajo otra. --- */
  .renglon {
    display: grid;
    grid-template-columns: 10rem minmax(6rem, 1fr) 5.2rem 35.5rem;
    align-items: center;
    column-gap: 1rem;
    padding: 0.5rem 1.1rem;
  }

  .renglon .pista {
    height: 10px;
  }

  .renglon .signo {
    font-size: 0.8rem;
  }

  .renglon .pie {
    display: grid;
    grid-template-columns: 6.5rem 9.5rem 6.5rem 1fr;
    column-gap: 0.8rem;
  }

  .renglon .queda {
    grid-column: 2;
  }

  .renglon .usos {
    grid-column: 3;
  }

  .renglon .vuelve {
    grid-column: 4;
  }

  .renglon .linea {
    font-variant-numeric: tabular-nums;
  }

  .renglon .alerta {
    grid-column: 1 / -1;
  }

  .sin-lectura {
    color: var(--tinta-2);
  }

  .sin-lectura i {
    color: #94a3b8;
  }

  /* Sin espacio a lo ancho: nombre y porcentaje arriba, la barra debajo y luego las cifras. */
  @media (max-width: 1080px) {
    .renglon {
      grid-template-columns: minmax(0, 1fr) auto;
      row-gap: 0.25rem;
      padding: 0.6rem 0.9rem;
    }

    .renglon .grafica,
    .renglon .pie {
      grid-column: 1 / -1;
    }

    .renglon .grafica {
      order: 1;
    }

    .renglon .pie {
      order: 2;
      display: flex;
      gap: 0.1rem 1rem;
    }

    .renglon .alerta {
      flex-basis: 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .relleno,
    .globo {
      transition: none;
    }
  }
</style>
