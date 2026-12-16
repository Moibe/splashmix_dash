<script>


  import { auth } from './firebase'
  import { user } from './authStore'
  import { signOut } from 'firebase/auth'
  import { getJSON } from './api'
  import { entrarConGoogle } from './entrar'
  import { t } from 'svelte-i18n'

  let error = $state(null)
  let dropdownOpen = $state(false)
  let avatarFallo = $state(false)
  let esAdmin = $state(false)

  // El enlace a /admin solo se muestra a quien el servidor reconoce como administrador.
  $effect(() => {
    const uid = $user?.uid
    esAdmin = false
    if (!uid) return
    getJSON('/admin/yo')
      .then((r) => { if ($user?.uid === uid) esAdmin = r?.admin === true })
      .catch(() => {})
  });
  
  $effect.pre(() => {
    if ($user) {
      console.log('Usuario logueado:', $user.displayName)
      console.log('Photo URL:', $user.photoURL)
    }
  });

  // Si venía usando las imágenes gratis sin cuenta, su sesión pasa a ser la de Google (ver entrar.js).
  async function handleGoogleLogin() {
    try {
      await entrarConGoogle()
      error = null
    } catch (err) {
      error = err.message
      console.error('Error al autenticarse:', err)
    }
  }

  async function handleLogout() {
    try {
      await signOut(auth)
      dropdownOpen = false
      error = null
    } catch (err) {
      error = err.message
      console.error('Error al cerrar sesión:', err)
    }
  }

  function toggleDropdown() {
    dropdownOpen = !dropdownOpen
  }
</script>

<style>
  .auth-container {
    margin: 0;
    padding: 0;
    background: transparent;
    border-radius: 12px;
    border: none;
    backdrop-filter: none;
  }

  .user-info {
    display: flex;
    align-items: center;
    gap: 1rem;
    justify-content: space-between;
    position: relative;
  }

  .user-profile {
    display: flex;
    align-items: center;
    gap: 1rem;
  }

  .user-avatar {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--login-anillo, transparent);
    object-fit: cover;
    background: #4A90E2;
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
    font-size: 1.5rem;
  }
  
  .avatar-fallback {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: #4A90E2;
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
    font-size: 1.5rem;
  }

  .user-details {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }

  .user-name {
    font-weight: bold;
    color: #333333;
    font-size: 0.9rem;
  }

  .user-email {
    font-size: 0.8rem;
    color: var(--login-tinta-2, #666666);
  }

  button {
    background: #4A90E2;
    color: white;
    border: 2px solid #4A90E2;
    padding: 0.5rem 1rem;
    border-radius: 6px;
    cursor: pointer;
    font-size: 1rem;
    transition: all 0.3s ease;
  }

  button:hover {
    background: #357ABD;
    border-color: #357ABD;
    transform: translateY(-2px);
    box-shadow: 0 4px 12px rgba(74, 144, 226, 0.4);
  }

  .logout-button {
    background: rgba(255, 255, 255, 0.2);
    color: #ffffff;
    border: 2px solid rgba(255, 255, 255, 0.3);
    padding: 0.4rem 0.8rem;
    font-size: 0.9rem;
    margin: 0;
    flex-shrink: 0;
  }

  .logout-button:hover {
    background: rgba(255, 255, 255, 0.3);
    border-color: rgba(255, 255, 255, 0.5);
  }

  .error {
    color: #fca5a5;
    margin-top: 0.5rem;
    font-size: 0.9rem;
  }

  .google-button {
    background: #4A90E2;
    color: #ffffff;
    border: 2px solid #4A90E2;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-weight: 500;
  }

  .google-button:hover {
    background: #357ABD;
    border-color: #357ABD;
  }

  .user-profile-button {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    background: none;
    border: none;
    border-radius: 999px;
    cursor: pointer;
    padding: 3px 12px 3px 3px;
    position: relative;
  }

  .user-profile-button:hover {
    background: var(--login-hover, #f1f5f9);
    transform: none;
    box-shadow: none;
  }

  .dropdown-arrow {
    font-size: 0.8rem;
    transition: transform 0.3s ease;
    color: var(--login-tinta-2, #666);
  }

  .user-profile-button.open .dropdown-arrow {
    transform: rotate(180deg);
  }

  .dropdown-menu {
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0;
    background: var(--login-menu-fondo, white);
    border: 1px solid var(--login-menu-borde, #e0e0e0);
    border-radius: 8px;
    box-shadow: var(--login-menu-sombra, 0 4px 12px rgba(0, 0, 0, 0.15));
    min-width: 200px;
    overflow: hidden;
    z-index: 1000;
  }

  .logout-button-menu {
    width: 100%;
    background: none;
    color: var(--login-menu-tinta, #333);
    border: none;
    padding: 0.8rem 1.2rem;
    cursor: pointer;
    text-align: left;
    font-size: 0.95rem;
    transition: all 0.2s ease;
  }

  .menu-link {
    display: block;
    color: var(--login-menu-tinta, #333);
    text-decoration: none;
    padding: 0.8rem 1.2rem;
    font-size: 0.95rem;
    border-bottom: 1px solid var(--login-menu-linea, #f0f0f0);
    transition: all 0.2s ease;
  }

  .menu-link:hover {
    background: var(--login-menu-hover, #f5f5f5);
    color: var(--login-menu-enlace, #2563eb);
  }

  .logout-button-menu:hover {
    background: var(--login-menu-hover, #f5f5f5);
    color: var(--login-menu-peligro, #d32f2f);
    transform: none;
    box-shadow: none;
  }

  .texto-corto,
  .menu-correo {
    display: none;
  }

  /* Teléfono: el botón dice solo "Entrar" y, con sesión, se ve el avatar; el correo pasa al
     menú que abre el avatar. Así la cabecera cabe en un renglón. */
  @media (max-width: 600px) {
    .google-button {
      padding: 0.4rem 0.75rem;
      font-size: 0.9rem;
      white-space: nowrap;
      gap: 0.35rem;
    }

    .texto-largo,
    .user-details {
      display: none;
    }

    .texto-corto {
      display: inline;
    }

    .user-profile-button {
      gap: 0.4rem;
    }

    .user-avatar,
    .avatar-fallback {
      width: 34px;
      height: 34px;
    }

    .menu-correo {
      display: block;
      padding: 0.7rem 1.2rem;
      font-size: 0.8rem;
      color: var(--login-menu-tinta-2, #666666);
      border-bottom: 1px solid var(--login-menu-linea, #f0f0f0);
      overflow-wrap: anywhere;
    }
  }
</style>

<div class="auth-container">
  {#if $user}
    <div class="user-info">
      <button class="user-profile-button" class:open={dropdownOpen} onclick={toggleDropdown}>
        <div class="user-profile">
          {#if $user.photoURL && !avatarFallo}
            <img
              src={$user.photoURL}
              alt="Avatar"
              class="user-avatar"
              onerror={() => { console.log('❌ Error cargando avatar'); avatarFallo = true }}
            />
          {:else}
            <div class="avatar-fallback">👤</div>
          {/if}
          <div class="user-details">
            <div class="user-email">{$user.email}</div>
          </div>
        </div>
        <span class="dropdown-arrow">▼</span>
      </button>
      
      {#if dropdownOpen}
        <div class="dropdown-menu">
          <div class="menu-correo">{$user.email}</div>
          {#if esAdmin}
            <a class="menu-link" href="/admin" data-sveltekit-reload onclick={() => (dropdownOpen = false)}>🗂️ Administración</a>
          {/if}
          <button class="logout-button-menu" onclick={handleLogout}>🚪 {$t('login.logout')}</button>
        </div>
      {/if}
    </div>
  {:else}
    <button class="google-button" onclick={handleGoogleLogin} aria-label={$t('gratis.entrar')}>
      🔐 <span class="texto-largo">{$t('gratis.entrar')}</span><span class="texto-corto">{$t('login.short')}</span>
    </button>
  {/if}

  {#if error}
    <div class="error">{error}</div>
  {/if}
</div>
