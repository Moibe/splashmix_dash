<script>
  // Cuota de GPU usada, para /admin: un medidor por cada cuenta en rotación y otro con la suma.
  // Lo "usado" es lo que le falta al contador de la cuenta para llegar a su recarga diaria.
  import Medidor from './Medidor.svelte'
  import { cuotaDiariaDe, imagenesPosibles } from './proveedores'
  import { cuandoFue, recargaAtrasada } from './recarga'

  // cuentas: las de GET /api/admin/tokens, cada una con su `contador` (segundos, o null si no se leyó),
  // su `recarga` diaria (null si nadie la ha fijado: se usa la que le toca por omisión) y su
  // `ultimaRecarga` (milisegundos, o null si el cron todavía no anota ninguna).
  let { cuentas = [], atenuada = false } = $props()

  // Solo las cuentas que rotan gastan su contador; "costo" (el respaldo) no lleva uno.
  const enRotacion = $derived(cuentas.filter((c) => c.turno))

  const hayContador = (c) => c.contador !== null && c.contador !== undefined
  const recargaDe = (c) => c.recarga ?? cuotaDiariaDe(c.nombre, c.hf?.pro)

  const total = $derived.by(() => {
    const suma = { restante: 0, limite: 0, imagenes: 0, usos24h: 0, conContador: 0 }
    for (const c of enRotacion) {
      suma.usos24h += c.uso.ok24h
      if (!hayContador(c)) continue
      const queda = Math.max(0, c.contador)
      suma.conContador++
      suma.restante += queda
      // Mismo criterio que cada medidor: si el contador trae más que la recarga conocida, él manda.
      suma.limite += Math.max(recargaDe(c), queda)
      suma.imagenes += imagenesPosibles(c.contador)
    }
    return suma
  })
</script>

<section class="cuota" class:atenuada aria-labelledby="titulo-cuota">
  <h2 id="titulo-cuota">Cuota de GPU usada</h2>
  {#if enRotacion.length === 0}
    <p class="leyenda">Ninguna cuenta de la rotación tiene token, así que no hay contadores que mostrar.</p>
  {:else}
    <p class="leyenda">Segundos gastados del contador de cada cuenta en rotación desde su última recarga diaria.</p>
    <div class="medidores">
      {#if enRotacion.length > 1}
        <Medidor
          titulo="Total en rotación"
          subtitulo="{enRotacion.length} cuentas"
          restante={total.conContador ? total.restante : null}
          limite={total.conContador ? total.limite : null}
          imagenes={total.imagenes}
          usos24h={total.usos24h}
          nombreLimite="de recarga diaria en total"
        />
      {/if}
      {#each enRotacion as c (c.nombre)}
        <Medidor
          titulo={c.nombre}
          subtitulo="{c.turno}.º en la rotación{c.hf?.pro ? ' · PRO' : ''}"
          restante={hayContador(c) ? c.contador : null}
          limite={recargaDe(c)}
          imagenes={hayContador(c) ? imagenesPosibles(c.contador) : 0}
          usos24h={c.uso.ok24h}
          ultimaRecarga={c.ultimaRecarga == null ? null : cuandoFue(c.ultimaRecarga)}
          recargaAtrasada={c.ultimaRecarga != null && recargaAtrasada(c.ultimaRecarga)}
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
