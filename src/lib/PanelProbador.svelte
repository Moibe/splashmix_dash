<script>
  // Panel de /admin → «Probador»: cómo etiquetan hoy un prompt el clasificador (explícito, personaje,
  // texto) y el detector de estilos. Le pregunta al servidor, que consulta a OpenAI con las mismas
  // instrucciones y el mismo modelo que al crear una imagen. Aquí no se crea ninguna imagen, no se
  // anota nada en la bitácora y no se mueve ningún contador.
  import { onDestroy, onMount, tick } from 'svelte'
  import { escucharAvisos } from './banderas'
  import { aCsv, descargar } from './estudio'
  import { EJEMPLOS, MAX_LARGO, MAX_PROMPTS, NOMBRE_ETIQUETA, VECES, enPartes, filasCsv, leerPrompts, nombreDeTipo, resumir, totales } from './probador'

  // leer(): { modelo, conClave, maxIntentos, instrucciones: { clasificar, clasificarPersonajes, estilos } }
  // probar(prompts, veces, personajes): { modelo, conClave, resultados: [{ prompt, clasificacion: [...], estilos: [...] }] }
  let { leer, probar, ocupado = $bindable(false) } = $props()

  let texto = $state('')
  let veces = $state(1)
  let fase = $state('espera') // espera | probando | listo
  let falla = $state('')
  let aviso = $state('')
  let hechos = $state(0)
  let porProbar = $state(0)
  let detenida = $state(false)
  let filas = $state.raw([])
  let servidor = $state.raw(null)
  let modelo = $state('')
  // Cada corrida lleva su número: lo que conteste una anterior (o una que se dejó al cambiar de pestaña) se descarta.
  let corrida = 0
  // Las veces con que se llenó la tabla: «Repetir» pregunta igual aunque el selector haya cambiado después.
  let vecesDeLaTabla = 1
  // Qué clasificador se prueba: el de solo etiquetas o el que además dice cuáles personajes.
  let conPersonajes = $state(false)
  // Con cuál se llenó la tabla: de eso dependen la columna «Personajes», «Repetir» y el CSV.
  let personajesDeLaTabla = $state(false)
  // Cuál usa la página en este momento (bandera «Guardar cuál personaje aparece»). null = aún no se sabe.
  let enPagina = $state(null)
  // Mientras la persona no mueva el selector, se queda en el que usa la página.
  let eligio = false
  let dejarDeEscuchar = null

  function elegir(valor) {
    eligio = true
    conPersonajes = valor
  }

  $effect(() => {
    ocupado = fase === 'probando'
  })

  onMount(async () => {
    dejarDeEscuchar = escucharAvisos((avisos) => {
      enPagina = avisos.clasificar_personajes === true
      if (!eligio && fase !== 'probando') conPersonajes = enPagina
    })
    try {
      servidor = await leer()
      modelo = servidor?.modelo ?? ''
    } catch (err) {
      console.warn('No se pudo leer con qué prueba el servidor:', err?.message || err)
    }
  })

  onDestroy(() => {
    corrida++
    dejarDeEscuchar?.()
  })

  const COLOR = { explicit: 'rojo', specific_character: 'azul', text_heavy: 'ambar', normal: 'gris' }
  const COLOR_NOTA = { bien: 'verde', a_veces: 'ambar', mal: 'rojo' }
  const sinClave = $derived(servidor?.conClave === false)
  const t = $derived(totales(filas))
  const hayEsperado = $derived(filas.some((f) => f.r.ejemplo))
  const segundos = (ms) => (ms === null || ms === undefined ? '—' : `${(ms / 1000).toFixed(1)} s`)
  const intentosDe = (f) => Math.max(f.clasificacion.length, f.estilos.length)
  const hoy = () => new Date().toISOString().slice(0, 10)

  // El rechazo por límite de la cuenta (por minuto, o sin saldo) lo provoca consultar muchas veces
  // seguidas: no dice nada del clasificador. Se dice en claro y se puede repetir solo lo que faltó.
  const LIMITE = 'OpenAI HTTP 429'
  const enPalabras = (error) => (error === LIMITE ? 'límite de la cuenta de OpenAI (HTTP 429)' : error)
  const leFalta = (f) => f.r.sinTipo.length > 0 || f.r.sinEstilos.length > 0
  const porLimite = $derived(filas.some((f) => [...f.r.sinTipo, ...f.r.sinEstilos].some((s) => s.error === LIMITE)))

  // Lo que dice la marca de «Esperado»: con palabras, no solo con el color.
  function marcaEsperada(nota, esperado) {
    if (nota === 'bien') return `✓ ${esperado}`
    if (nota === 'mal') return `✗ se esperaba ${esperado}`
    if (nota === 'a_veces') return `≈ solo a veces ${esperado}`
    return `sin respuesta · se esperaba ${esperado}`
  }

  function detalle(cuenta) {
    if (cuenta.con === 0) return 'Solo los ejemplos traen respuesta esperada'
    const partes = []
    if (cuenta.aVeces) partes.push(`${cuenta.aVeces} solo a veces`)
    if (cuenta.mal) partes.push(`${cuenta.mal} con otra respuesta`)
    return partes.length ? partes.join(' · ') : 'Todos como se esperaba'
  }

  // El ejemplo que se ve en el campo vacío. Ahí, Tab lo convierte en texto de verdad, como quien acepta
  // una sugerencia. Con algo escrito, o con Mayús+Tab, el tabulador pasa de un control a otro como siempre.
  const MUESTRA = 'Un paisaje nevado como un western de Tarantino'
  const ofreceMuestra = $derived(texto === '' && fase !== 'probando')

  function alTeclear(evento) {
    if (evento.key !== 'Tab' || evento.shiftKey || evento.ctrlKey || evento.altKey || evento.metaKey || evento.isComposing) return
    if (texto !== '') return
    evento.preventDefault()
    const campo = evento.currentTarget
    texto = MUESTRA
    falla = ''
    // El cursor, al final de lo escrito.
    tick().then(() => campo.setSelectionRange(MUESTRA.length, MUESTRA.length))
  }

  function cargarEjemplos() {
    texto = EJEMPLOS.map((ejemplo) => ejemplo.prompt).join('\n')
    falla = ''
  }

  // Pregunta los prompts por tandas y le pasa a `guardar` las filas de cada tanda.
  async function correr(prompts, vecesAhora, personajesAhora, guardar) {
    const turno = ++corrida
    detenida = false
    fase = 'probando'
    hechos = 0
    porProbar = prompts.length
    try {
      for (const parte of enPartes(prompts, vecesAhora, servidor?.maxIntentos ?? 10)) {
        if (detenida || turno !== corrida) break
        const respuesta = await probar(parte, vecesAhora, personajesAhora)
        if (turno !== corrida) return
        if (respuesta.conClave === false) {
          servidor = { ...(servidor ?? {}), conClave: false }
          break
        }
        modelo = respuesta.modelo ?? modelo
        guardar(respuesta.resultados.map((resultado) => ({ ...resultado, r: resumir(resultado) })))
        hechos += parte.length
      }
      if (detenida && hechos < porProbar) aviso = `Se detuvo: se probaron ${hechos} de ${porProbar}.`
    } catch (err) {
      if (turno !== corrida) return
      console.error('El probador no pudo seguir:', err)
      falla = err?.message || 'No se pudo probar'
      if (hechos) aviso = `Se alcanzaron a probar ${hechos} de ${porProbar}.`
    } finally {
      if (turno === corrida) fase = filas.length ? 'listo' : 'espera'
    }
  }

  async function probarTodo() {
    const leido = leerPrompts(texto)
    falla = ''
    aviso = ''
    if (leido.prompts.length === 0) {
      falla = leido.largos
        ? `Cada prompt puede tener hasta ${MAX_LARGO} caracteres.`
        : 'Escribe al menos un prompt, uno por renglón.'
      return
    }
    const notas = []
    if (leido.sobran) notas.push(`Se prueban los primeros ${MAX_PROMPTS}; quedan fuera ${leido.sobran}.`)
    if (leido.largos) notas.push(`${leido.largos} se ${leido.largos === 1 ? 'saltó' : 'saltaron'} por pasar de ${MAX_LARGO} caracteres.`)
    aviso = notas.join(' ')

    filas = []
    vecesDeLaTabla = veces
    personajesDeLaTabla = conPersonajes
    await correr(leido.prompts, veces, conPersonajes, (nuevas) => {
      filas = [...filas, ...nuevas]
    })
  }

  // Vuelve a preguntar solo los prompts con algún intento sin respuesta y cambia sus filas por las nuevas.
  async function repetirFaltantes() {
    const faltan = filas.filter(leFalta).map((f) => f.prompt)
    if (faltan.length === 0) return
    falla = ''
    aviso = ''
    await correr(faltan, vecesDeLaTabla, personajesDeLaTabla, (nuevas) => {
      const porPrompt = new Map(nuevas.map((nueva) => [nueva.prompt, nueva]))
      filas = filas.map((f) => porPrompt.get(f.prompt) ?? f)
    })
  }

  const bajar = () => descargar(`splashmix-probador-${hoy()}.csv`, aCsv(filasCsv(filas, modelo, personajesDeLaTabla)))
</script>

<div class="panel">
  <section class="inicio">
    <h2>Probador de clasificadores</h2>
    <p>
      Escribe prompts, uno por renglón, y mira cómo los etiquetan hoy el clasificador (explícito, personaje, texto) y el detector de
      estilos. Son las mismas instrucciones y el mismo modelo que usa la página al crear una imagen, pero aquí no se crea ninguna
      imagen, no se anota nada en «Generaciones» y no se mueve ningún contador.
    </p>

    <div class="rotulo-campo">
      <label class="rotulo" for="probador-prompts">Prompts</label>
      {#if ofreceMuestra}<span class="atajo" id="probador-atajo">Tab para usar el ejemplo</span>{/if}
    </div>
    <textarea
      id="probador-prompts"
      rows="7"
      bind:value={texto}
      placeholder={MUESTRA}
      spellcheck="false"
      disabled={fase === 'probando'}
      aria-describedby={ofreceMuestra ? 'probador-atajo' : undefined}
      onkeydown={alTeclear}
    ></textarea>

    <div class="controles">
      <div class="ajustes">
        <div class="veces">
          <span class="rotulo" id="probador-veces">Veces por prompt</span>
          <div class="segmentos" role="group" aria-labelledby="probador-veces">
            {#each VECES as n (n)}
              <button type="button" class="segmento" class:activo={veces === n} aria-pressed={veces === n} disabled={fase === 'probando'} onclick={() => (veces = n)}>{n}</button>
            {/each}
          </div>
        </div>
        <div class="clasificador">
          <span class="rotulo" id="probador-clasificador">Clasificador</span>
          <div class="segmentos" role="group" aria-labelledby="probador-clasificador">
            <button type="button" class="segmento" class:activo={!conPersonajes} aria-pressed={!conPersonajes} disabled={fase === 'probando'} onclick={() => elegir(false)}>Solo etiquetas</button>
            <button type="button" class="segmento" class:activo={conPersonajes} aria-pressed={conPersonajes} disabled={fase === 'probando'} onclick={() => elegir(true)}>Etiquetas y personajes</button>
          </div>
        </div>
      </div>
      <div class="botones">
        {#if fase === 'probando'}
          <button type="button" class="boton secundario" onclick={() => (detenida = true)} disabled={detenida}>
            {detenida ? 'Deteniendo…' : 'Detener'}
          </button>
        {:else}
          <button type="button" class="boton secundario" onclick={cargarEjemplos}>Cargar ejemplos</button>
        {/if}
        <button type="button" class="boton" onclick={probarTodo} disabled={fase === 'probando' || sinClave}>
          {fase === 'probando' ? `Probando… ${hechos} de ${porProbar}` : 'Probar'}
        </button>
      </div>
    </div>
    <p class="pista">Con 3 o 5 veces se ve si la respuesta cambia de un intento a otro. Cada intento son dos consultas a OpenAI.</p>
    {#if enPagina !== null}
      <p class="pista" id="probador-en-pagina">
        {#if enPagina}
          La página usa hoy el clasificador de «Etiquetas y personajes»: además de etiquetar, dice cuáles personajes. Se apaga en «Banderas» → «Guardar cuál personaje aparece».
        {:else}
          La página usa hoy el clasificador de «Solo etiquetas». El de «Etiquetas y personajes» dice además cuáles personajes; se prende en «Banderas» → «Guardar cuál personaje aparece».
        {/if}
      </p>
    {/if}

    <div aria-live="polite">
      {#if sinClave}
        <p class="falla" role="alert">Este servidor no tiene clave de OpenAI, así que no hay con qué probar.</p>
      {/if}
      {#if falla}
        <p class="falla" role="alert">{falla}</p>
      {/if}
      {#if aviso}
        <p class="pista">{aviso}</p>
      {/if}
    </div>
  </section>

  {#if filas.length > 0}
    <section class="resumen" aria-label="Resumen de la prueba">
      <div class="tarjeta">
        <div class="cuenta">{t.tipo.con ? `${t.tipo.bien} de ${t.tipo.con}` : '—'}</div>
        <div class="titulo">Tipo como se esperaba</div>
        <div class="nota">{detalle(t.tipo)}</div>
      </div>
      <div class="tarjeta">
        <div class="cuenta">{t.estilo.con ? `${t.estilo.bien} de ${t.estilo.con}` : '—'}</div>
        <div class="titulo">Estilo como se esperaba</div>
        <div class="nota">{detalle(t.estilo)}</div>
      </div>
      <div class="tarjeta">
        <div class="cuenta">{t.repetidos ? `${t.cambian} de ${t.repetidos}` : '—'}</div>
        <div class="titulo">Cambian de un intento a otro</div>
        <div class="nota">{t.repetidos ? 'Prompts que no salieron igual todas las veces' : 'Pide 3 o 5 veces por prompt para verlo'}</div>
      </div>
      <div class="tarjeta">
        <div class="cuenta">{segundos(t.msTipo)}</div>
        <div class="titulo">Tarda el clasificador</div>
        <div class="nota">El detector de estilos: {segundos(t.msEstilos)}</div>
      </div>
    </section>

    <div class="barra-tabla">
      <span>
        {filas.length} {filas.length === 1 ? 'prompt' : 'prompts'}{modelo ? ` · modelo ${modelo}` : ''}{#if t.sinRespuesta}{' · '}<strong class="alerta">{t.sinRespuesta} con intentos sin respuesta</strong>{/if}
      </span>
      <div class="botones">
        {#if t.sinRespuesta}
          <button type="button" class="boton secundario" onclick={repetirFaltantes} disabled={fase === 'probando' || sinClave}>
            {t.sinRespuesta === 1 ? 'Repetir el que no contestó' : `Repetir los ${t.sinRespuesta} que no contestaron`}
          </button>
        {/if}
        <button type="button" class="boton secundario" onclick={bajar} disabled={fase === 'probando'}>Descargar CSV</button>
      </div>
    </div>
    {#if porLimite}
      <p class="aviso-tabla">
        OpenAI rechazó algunos intentos por el límite de tu cuenta (HTTP 429). Lo más común es el límite por minuto: espera un
        minuto y repite los que no contestaron. Si sigue igual, revisa el saldo de tu cuenta de OpenAI.
      </p>
    {/if}

    <div class="tabla-scroll">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Prompt</th>
            <th>Tipo</th>
            {#if personajesDeLaTabla}<th>Personajes</th>{/if}
            <th>Estilos</th>
            {#if hayEsperado}<th>Esperado</th>{/if}
            <th class="num">Tardó<span class="sub">tipo · estilos</span></th>
          </tr>
        </thead>
        <tbody>
          {#each filas as f, i (f.prompt)}
            {@const repetido = intentosDe(f) > 1}
            <tr>
              <td class="id">{i + 1}</td>
              <td class="largo">
                {f.prompt}
                {#if f.r.ejemplo}<span class="sub">{f.r.ejemplo.grupo}</span>{/if}
              </td>
              <td class="largo">
                {#each f.r.tipos as v (v.clave)}
                  <div class="variante">
                    {#each v.etiquetas as etiqueta}
                      <span class="marca {COLOR[etiqueta] ?? 'gris'}">{NOMBRE_ETIQUETA[etiqueta] ?? etiqueta}</span>{' '}
                    {:else}
                      <span class="marca gris">sin etiquetas</span>
                    {/each}
                    {#if repetido}<span class="cuantas">×{v.veces}</span>{/if}
                    {#if v.motivo}<span class="sub">{v.motivo}</span>{/if}
                  </div>
                {/each}
                {#each f.r.sinTipo as s (s.clave)}
                  <div class="variante sin">Sin respuesta: {enPalabras(s.error)}{#if repetido}{' '}<span class="cuantas">×{s.veces}</span>{/if}</div>
                {/each}
              </td>
              {#if personajesDeLaTabla}
                <td class="largo">
                  {#each f.r.personajes as v (v.clave)}
                    <div class="variante">
                      {#if v.lista.length > 0}{v.lista.join(', ')}{:else}<span class="ninguno">ninguno</span>{/if}
                      {#if repetido}<span class="cuantas">×{v.veces}</span>{/if}
                    </div>
                  {:else}
                    <span class="ninguno">—</span>
                  {/each}
                </td>
              {/if}
              <td class="largo">
                {#each f.r.estilos as v (v.clave)}
                  <div class="variante">
                    {#if v.lista.length > 0}{v.lista.join(', ')}{:else}<span class="ninguno">ninguno</span>{/if}
                    {#if repetido}<span class="cuantas">×{v.veces}</span>{/if}
                  </div>
                {/each}
                {#each f.r.sinEstilos as s (s.clave)}
                  <div class="variante sin">Sin respuesta: {enPalabras(s.error)}{#if repetido}{' '}<span class="cuantas">×{s.veces}</span>{/if}</div>
                {/each}
              </td>
              {#if hayEsperado}
                <td class="esperado">
                  {#if f.r.ejemplo}
                    {@const ejemplo = f.r.ejemplo}
                    <div class="variante">
                      {#if ejemplo.tipo === null}
                        <span class="marca gris" title="La regla de hoy no dice qué debe salir aquí">tipo: a tu criterio</span>
                      {:else}
                        <span class="marca {COLOR_NOTA[f.r.notaTipo] ?? 'gris'}">{marcaEsperada(f.r.notaTipo, nombreDeTipo(ejemplo.tipo))}</span>
                      {/if}
                    </div>
                    <div class="variante">
                      {#if ejemplo.estilo === null}
                        <span class="marca gris" title="Puede contarse o no como un estilo">estilo: a tu criterio</span>
                      {:else}
                        <span class="marca {COLOR_NOTA[f.r.notaEstilo] ?? 'gris'}">{marcaEsperada(f.r.notaEstilo, ejemplo.estilo ? 'con estilo' : 'sin estilo')}</span>
                      {/if}
                    </div>
                  {/if}
                </td>
              {/if}
              <td class="num">{segundos(f.r.msTipo)} · {segundos(f.r.msEstilos)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  {#if servidor?.instrucciones}
    <details class="instrucciones">
      <summary>Ver las instrucciones que usan hoy{servidor.modelo ? ` (modelo ${servidor.modelo})` : ''}</summary>
      <h3>Clasificador del prompt · solo etiquetas</h3>
      <pre>{servidor.instrucciones.clasificar}</pre>
      {#if servidor.instrucciones.clasificarPersonajes}
        <h3>Clasificador del prompt · etiquetas y personajes</h3>
        <pre>{servidor.instrucciones.clasificarPersonajes}</pre>
      {/if}
      <h3>Detector de estilos</h3>
      <pre>{servidor.instrucciones.estilos}</pre>
    </details>
  {/if}

  <div class="notas">
    <p><strong>Qué hace la página con cada etiqueta</strong>: «explícito» suma 1 al contador de explícitos del usuario, que es uno de los umbrales de la oferta de compra; «personaje» suma 1 a su contador de personajes; «texto» y «normal» solo quedan anotados. Cuando no se detecta ningún estilo, la página puede agregar «al estilo Caravaggio».</p>
    <p><strong>Tipo</strong> es lo que quedaría escrito en la columna «Tipo» de «Generaciones». Debajo va el motivo que dio el clasificador.</p>
    <p><strong>Personajes</strong> sale al probar el clasificador de «Etiquetas y personajes»: los nombres que dio, separados por comas cuando son varios, como quedarían en la columna «Personajes» de «Generaciones».</p>
    <p><strong>Esperado</strong> solo sale en los ejemplos: es la respuesta que corresponde a la regla como está escrita hoy. Los de «a tu criterio» son casos que la regla no deja claros.</p>
    <p>Cada intento son dos consultas a OpenAI (clasificar y estilos); toda la lista de ejemplos, una vez, cuesta unos centavos.</p>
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

  .inicio > p {
    margin: 0.3rem 0 0.9rem;
    max-width: 760px;
    color: #64748b;
    font-size: 0.85rem;
    line-height: 1.5;
  }

  .rotulo {
    display: block;
    font-size: 0.82rem;
    font-weight: 600;
    color: #475569;
    margin-bottom: 0.3rem;
  }

  .rotulo-campo {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 1rem;
    max-width: 760px;
  }

  .atajo {
    font-size: 0.78rem;
    color: #64748b;
  }

  textarea {
    display: block;
    width: 100%;
    max-width: 760px;
    box-sizing: border-box;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 0.55rem 0.7rem;
    font: inherit;
    font-size: 0.9rem;
    line-height: 1.5;
    color: #333;
    background: white;
    resize: vertical;
  }

  textarea:focus {
    outline: 2px solid #4a90e2;
    outline-offset: 0;
    border-color: #4a90e2;
  }

  textarea:disabled {
    opacity: 0.6;
  }

  .controles {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 1rem;
    flex-wrap: wrap;
    max-width: 760px;
    margin-top: 0.8rem;
  }

  .botones {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .ajustes {
    display: flex;
    gap: 1.2rem;
    flex-wrap: wrap;
  }

  .segmentos {
    display: inline-flex;
    gap: 3px;
    padding: 3px;
    background: #f1f5f9;
    border-radius: 8px;
  }

  .segmento {
    background: none;
    border: none;
    border-radius: 6px;
    padding: 0.4rem 0.85rem;
    cursor: pointer;
    font: inherit;
    font-size: 0.85rem;
    color: #475569;
    transition: all 0.2s ease;
  }

  .segmento:hover:not(:disabled):not(.activo) {
    background: #e2e8f0;
  }

  .segmento.activo {
    background: linear-gradient(135deg, #0052cc 0%, #004999 100%);
    color: white;
    box-shadow: 0 1px 4px rgba(0, 82, 204, 0.35);
  }

  .segmento:disabled {
    cursor: default;
    opacity: 0.6;
  }

  .segmento:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }

  .inicio .pista {
    margin: 0.6rem 0 0;
    color: #64748b;
    font-size: 0.8rem;
  }

  .inicio .falla {
    margin: 0.7rem 0 0;
    color: #b91c1c;
    font-size: 0.85rem;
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

  .barra-tabla {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    padding: 0.7rem 1rem;
    border-top: 1px solid #e5e7eb;
    color: #64748b;
    font-size: 0.85rem;
  }

  .aviso-tabla {
    margin: 0;
    padding: 0 1rem 0.8rem;
    max-width: 760px;
    color: #92400e;
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .alerta {
    color: #b91c1c;
  }

  .tabla-scroll {
    overflow-x: auto;
  }

  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 0.85rem;
  }

  th {
    text-align: left;
    background: #f8fafc;
    color: #475569;
    font-weight: 600;
    padding: 0.6rem 0.7rem;
    border-bottom: 2px solid #e5e7eb;
    white-space: nowrap;
  }

  td {
    padding: 0.5rem 0.7rem;
    border-bottom: 1px solid #f1f5f9;
    white-space: nowrap;
    vertical-align: top;
    color: #333;
  }

  td.largo {
    white-space: normal;
    min-width: 200px;
    max-width: 380px;
    overflow-wrap: anywhere;
  }

  td.id {
    color: #94a3b8;
  }

  th.num,
  td.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  tbody tr:hover {
    background: #f8fafc;
  }

  .sub {
    display: block;
    color: #64748b;
    font-size: 0.78rem;
    font-weight: 400;
    margin-top: 0.15rem;
  }

  .variante + .variante {
    margin-top: 0.4rem;
  }

  .variante.sin {
    color: #b91c1c;
  }

  .cuantas {
    margin-left: 0.2rem;
    color: #64748b;
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }

  .ninguno {
    color: #94a3b8;
  }

  .marca {
    display: inline-block;
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
    font-size: 0.75rem;
    font-weight: 600;
    margin-right: 0.2rem;
  }

  .marca.verde {
    background: #dcfce7;
    color: #166534;
  }

  .marca.rojo {
    background: #fee2e2;
    color: #b91c1c;
  }

  .marca.gris {
    background: #f1f5f9;
    color: #64748b;
  }

  .marca.ambar {
    background: #fef3c7;
    color: #92400e;
  }

  .marca.azul {
    background: #dbeafe;
    color: #1e40af;
  }

  .instrucciones {
    border-top: 1px solid #e5e7eb;
    padding: 0.8rem 1rem;
    font-size: 0.85rem;
    color: #333;
  }

  .instrucciones summary {
    cursor: pointer;
    color: #2563eb;
    font-weight: 600;
  }

  .instrucciones summary:focus-visible {
    outline: 2px solid #4a90e2;
    outline-offset: 2px;
  }

  .instrucciones h3 {
    margin: 0.9rem 0 0.3rem;
    font-size: 0.85rem;
    font-weight: 600;
    color: #333;
  }

  .instrucciones pre {
    margin: 0;
    padding: 0.7rem 0.8rem;
    max-width: 860px;
    background: #f8fafc;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.78rem;
    line-height: 1.5;
    color: #334155;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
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

  .boton:hover:not(:disabled) {
    background: #357abd;
    border-color: #357abd;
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

  @media (prefers-reduced-motion: reduce) {
    .boton,
    .segmento {
      transition: none;
    }
  }
</style>
