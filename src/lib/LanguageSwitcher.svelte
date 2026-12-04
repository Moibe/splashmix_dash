<script>
  import { locale } from 'svelte-i18n'
</script>

<div class="language-switcher">
  <button
    class="lang-btn"
    class:active={$locale === 'es'}
    onclick={() => {
      locale.set('es')
      localStorage.setItem('locale', 'es')
    }}
    title="Español"
  >
    <i class="fa-solid fa-pepper-hot"></i>
    ES
  </button>
  <button
    class="lang-btn"
    class:active={$locale === 'en'}
    onclick={() => {
      locale.set('en')
      localStorage.setItem('locale', 'en')
    }}
    title="English"
  >
    <i class="fa-solid fa-burger"></i>
    EN
  </button>
</div>

<style>
  .language-switcher {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  /* Botones de vidrio, para la cabecera oscura de la página. */
  .lang-btn {
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.22);
    border-radius: 8px;
    font-size: 14px;
    cursor: pointer;
    padding: 6px 10px;
    transition: all 0.3s ease;
    color: rgba(255, 255, 255, 0.8);
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .flag {
    width: 20px;
    height: 13px;
    border-radius: 2px;
  }

  .lang-btn:hover {
    border-color: rgba(140, 190, 255, 0.7);
    background: rgba(255, 255, 255, 0.12);
    color: white;
    transform: scale(1.06);
  }

  .lang-btn:focus-visible {
    outline: 2px solid #9cc8ff;
    outline-offset: 2px;
  }

  .lang-btn.active {
    border-color: rgba(140, 190, 255, 0.85);
    background: rgba(74, 144, 226, 0.35);
    color: white;
    font-weight: bold;
    box-shadow: 0 0 12px rgba(74, 144, 226, 0.35);
  }

  /* Teléfono: solo ES / EN, para que la cabecera quepa en un renglón. */
  @media (max-width: 600px) {
    .language-switcher {
      gap: 6px;
    }

    .lang-btn {
      padding: 4px 8px;
      font-size: 13px;
    }

    .lang-btn i {
      display: none;
    }
  }

  @media (max-width: 359px) {
    .language-switcher {
      gap: 4px;
    }

    .lang-btn {
      padding: 4px 6px;
    }
  }
</style>
