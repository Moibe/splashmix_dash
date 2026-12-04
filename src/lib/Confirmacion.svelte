<script>
  // Modal para confirmar algo delicado antes de hacerlo, con el mismo lenguaje que los demás
  // modales del sitio (velo oscuro con desenfoque, caja blanca redondeada). Esc o «Cancelar»
  // lo cierran sin hacer nada; Tab no se sale de él.
  import { onMount } from 'svelte'

  let { titulo, texto, textoConfirmar = 'Sí, cambiar', alConfirmar, alCancelar } = $props()

  let caja = $state()

  function teclas(evento) {
    if (evento.key === 'Escape') {
      evento.preventDefault()
      alCancelar()
      return
    }
    if (evento.key !== 'Tab' || !caja) return
    const enfocables = [...caja.querySelectorAll('button:not(:disabled)')]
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
    return () => {
      document.body.style.overflow = antes
    }
  })
</script>

<svelte:window onkeydown={teclas} />

<div class="fondo">
  <div class="caja" role="alertdialog" aria-modal="true" aria-labelledby="confirmacion-titulo" aria-describedby="confirmacion-texto" tabindex="-1" bind:this={caja}>
    <h2 id="confirmacion-titulo">{titulo}</h2>
    <p id="confirmacion-texto">{texto}</p>
    <div class="pie">
      <button type="button" class="boton secundario" onclick={alCancelar}>Cancelar</button>
      <button type="button" class="boton" onclick={alConfirmar}>{textoConfirmar}</button>
    </div>
  </div>
</div>

<style>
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
    max-width: 440px;
    padding: 1.3rem 1.5rem 1.2rem;
    box-sizing: border-box;
    color: #333;
    font-size: 0.92rem;
    outline: none;
  }

  h2 {
    margin: 0 0 0.6rem;
    color: #0052cc;
    font-size: 1.2rem;
    font-weight: 700;
  }

  p {
    margin: 0;
    color: #475569;
    line-height: 1.5;
  }

  .pie {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    margin-top: 1.2rem;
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

  .boton:hover {
    background: #357abd;
    border-color: #357abd;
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

  .boton:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }
</style>
