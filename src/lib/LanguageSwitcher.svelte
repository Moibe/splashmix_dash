<script>
  // El idioma de la página: un botón con el idioma actual que abre el menú con todos.
  import { locale } from 'svelte-i18n'
  import { IDIOMAS, elegirIdioma, idiomaDe } from './i18n'

  // claro: para ponerlo sobre un fondo blanco (la ventana de bienvenida).
  let { claro = false } = $props()

  let abierto = $state(false)
  let raiz = $state()
  let boton = $state()
  let lista = $state()

  const actual = $derived(idiomaDe($locale) ?? IDIOMAS[0])

  function elegir(codigo) {
    elegirIdioma(codigo, { aMano: true })
    abierto = false
    boton?.focus()
  }

  function alternar() {
    abierto = !abierto
  }

  // Al abrir, el foco va al idioma actual para seguir con las flechas.
  $effect(() => {
    if (abierto) lista?.querySelector('[aria-checked="true"]')?.focus()
  })

  function alPulsarFuera(e) {
    if (abierto && raiz && !raiz.contains(e.target)) abierto = false
  }

  function alTeclear(e) {
    if (!abierto) return
    if (e.key === 'Escape') {
      abierto = false
      boton?.focus()
      return
    }
    const opciones = [...(lista?.querySelectorAll('button') ?? [])]
    const i = opciones.indexOf(document.activeElement)
    let destino = null
    if (e.key === 'ArrowDown') destino = opciones[(i + 1) % opciones.length]
    else if (e.key === 'ArrowUp') destino = opciones[(i - 1 + opciones.length) % opciones.length]
    else if (e.key === 'Home') destino = opciones[0]
    else if (e.key === 'End') destino = opciones.at(-1)
    if (destino) {
      e.preventDefault()
      destino.focus()
    }
  }
</script>

<svelte:window onpointerdown={alPulsarFuera} onkeydown={alTeclear} />

<div class="language-switcher" bind:this={raiz}>
  <button
    type="button"
    class="lang-btn"
    class:abierto
    class:claro
    bind:this={boton}
    onclick={alternar}
    aria-haspopup="menu"
    aria-expanded={abierto}
    aria-label={actual.nombre}
    title={actual.nombre}
  >
    <i class="fa-solid fa-globe" aria-hidden="true"></i>
    <span class="codigo">{actual.codigo.toUpperCase()}</span>
    <i class="fa-solid fa-chevron-down flecha" aria-hidden="true"></i>
  </button>

  {#if abierto}
    <div class="menu" role="menu" bind:this={lista}>
      {#each IDIOMAS as idioma (idioma.codigo)}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={idioma.codigo === actual.codigo}
          class="opcion"
          class:activa={idioma.codigo === actual.codigo}
          lang={idioma.codigo}
          onclick={() => elegir(idioma.codigo)}
        >
          <span class="nombre">{idioma.nombre}</span>
          <span class="sigla">{idioma.codigo.toUpperCase()}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .language-switcher {
    position: relative;
    display: flex;
    align-items: center;
    /* El menú no se voltea con el árabe: la cabecera conserva su distribución. */
    direction: ltr;
  }

  /* Botón de vidrio, para la cabecera oscura de la página. */
  .lang-btn {
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.22);
    border-radius: 8px;
    font-size: 14px;
    font-weight: bold;
    cursor: pointer;
    padding: 6px 10px;
    transition: all 0.3s ease;
    color: rgba(255, 255, 255, 0.9);
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .lang-btn:hover,
  .lang-btn.abierto {
    border-color: rgba(140, 190, 255, 0.7);
    background: rgba(255, 255, 255, 0.12);
    color: white;
  }

  .lang-btn.claro {
    background: #f1f5fb;
    border-color: #c5d3e8;
    color: #0b3d91;
  }

  .lang-btn.claro:hover,
  .lang-btn.claro.abierto {
    background: #e3ecf9;
    border-color: #4a90e2;
    color: #0b3d91;
  }

  .lang-btn:focus-visible,
  .opcion:focus-visible {
    outline: 2px solid #9cc8ff;
    outline-offset: 2px;
  }

  .flecha {
    font-size: 10px;
    opacity: 0.8;
    transition: transform 0.2s ease;
  }

  .lang-btn.abierto .flecha {
    transform: rotate(180deg);
  }

  .menu {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 200;
    min-width: 170px;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background: rgba(8, 20, 60, 0.97);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border: 1px solid rgba(255, 255, 255, 0.22);
    border-radius: 10px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  }

  .opcion {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    width: 100%;
    padding: 8px 10px;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 7px;
    color: rgba(255, 255, 255, 0.88);
    font-size: 14px;
    text-align: left;
    cursor: pointer;
  }

  .opcion:hover {
    background: rgba(255, 255, 255, 0.12);
    color: white;
  }

  .opcion.activa {
    border-color: rgba(140, 190, 255, 0.85);
    background: rgba(74, 144, 226, 0.35);
    color: white;
    font-weight: bold;
  }

  .sigla {
    font-size: 11px;
    letter-spacing: 0.04em;
    opacity: 0.7;
  }

  @media (max-width: 600px) {
    .lang-btn {
      padding: 4px 8px;
      font-size: 13px;
    }
  }

  @media (max-width: 359px) {
    .lang-btn > .fa-globe {
      display: none;
    }
  }
</style>
