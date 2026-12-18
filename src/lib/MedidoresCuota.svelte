<script>
  // Cuota de GPU usada, para /admin: un medidor por cada cuenta en rotación y una barra con la suma. Es la que
  // reporta Hugging Face, con la que el servidor decide si una cuenta se puede usar (server/freno.ts).
  import Medidor from './Medidor.svelte'
  import { cuandoVuelve } from './recarga'

  // cuentas: las de GET /api/admin/tokens. `cuota` trae { estado, base, restante, vuelve, creditos, minimo },
  // o solo { estado, minimo } si no se pudo leer.
  let { cuentas = [], atenuada = false } = $props()

  const enRotacion = $derived(cuentas.filter((c) => c.turno))
  const leidas = $derived(enRotacion.filter((c) => c.cuota?.estado === 'ok'))
  const suma = (lista, valor) => lista.reduce((total, c) => total + valor(c), 0)
  const agotada = (c) => c.cuota.restante < c.cuota.minimo

  const SIN_LECTURA = {
    sin_permiso: 'A su token le falta permiso para leer la cuota',
    rechazada: 'Hugging Face rechaza su token',
    sin_respuesta: 'Hugging Face no respondió'
  }
  // Sin lectura, una cuenta PRO no se usa: podría gastar créditos. A las gratuitas las rechaza Hugging Face.
  function avisoDe(c) {
    const motivo = SIN_LECTURA[c.cuota?.estado]
    return motivo ? `${motivo}${c.hf?.pro === false ? '' : '; no se usa'}` : ''
  }
</script>

<section class="cuota" class:atenuada aria-labelledby="titulo-cuota">
  <h2 id="titulo-cuota">Cuota de GPU usada</h2>
  {#if enRotacion.length === 0}
    <p class="leyenda">Ninguna cuenta de la rotación tiene token, así que no hay cuotas que mostrar.</p>
  {:else}
    <p class="leyenda">Segundos de GPU que lleva cada cuenta en rotación desde su último reinicio, según Hugging Face.</p>
    <!-- El total va aparte y en barra, para que no se confunda con el medidor de una cuenta. -->
    {#if enRotacion.length > 1}
      <div class="total">
        <Medidor
          forma="barra"
          titulo="Total en rotación"
          subtitulo="{leidas.length < enRotacion.length ? `${leidas.length} de ` : ''}{enRotacion.length} cuentas"
          restante={leidas.length ? suma(leidas, (c) => c.cuota.restante) : null}
          limite={leidas.length ? suma(leidas, (c) => c.cuota.base) : null}
          agotada={leidas.every(agotada)}
          usos24h={suma(enRotacion, (c) => c.uso.ok24h)}
        />
      </div>
    {/if}
    <div class="medidores">
      {#each enRotacion as c (c.nombre)}
        <Medidor
          titulo={c.nombre}
          subtitulo="{c.turno}.º en la rotación{c.hf?.pro ? ' · PRO' : ''}"
          restante={c.cuota?.restante ?? null}
          limite={c.cuota?.base ?? null}
          agotada={agotada(c)}
          usos24h={c.uso.ok24h}
          vuelve={cuandoVuelve(c.cuota?.vuelve)}
          creditos={c.cuota?.creditos ?? 0}
          aviso={avisoDe(c)}
        />
      {/each}
    </div>
  {/if}
</section>

<style>
  .cuota {
    padding: 1rem 1rem 1.1rem;
    border-bottom: 1px solid #e5e7eb;
    transition: opacity 0.15s ease;
  }

  /* Mientras se vuelve a pedir, los medidores se quedan en su sitio, atenuados. */
  .cuota.atenuada {
    opacity: 0.5;
  }

  h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    color: #333;
  }

  .leyenda {
    margin: 0.2rem 0 0;
    color: #64748b;
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .total {
    margin-top: 0.9rem;
  }

  .medidores {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
    gap: 1rem;
    margin-top: 0.9rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .cuota {
      transition: none;
    }
  }
</style>
