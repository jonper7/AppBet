/* hoja_apuesta.js — hoja para registrar una apuesta (simple o combinada de 2 a 10 selecciones), con cálculo y reglas en vivo. */
const HOJA_APUESTA = {
  form: null,
  cantidad: 1, // selecciones visibles (1 = simple; 2 o más = combinada)
  stakeManual: false, // true cuando el usuario escribe el stake; si no, se calcula solo
  validando: false, // se activa al pulsar Registrar: entonces se muestran también los campos faltantes
  recientes: [], // partidos de hoy y ayer, para repetirlos con un toque
  CODIGOS_CAMPO: ['casa', 'stake', 'fuente', 'tipster', 'estado_emocional', 'confianza', 'partido', 'equipo_local', 'equipo_visitante', 'liga', 'fecha_partido', 'mercado', 'seleccion', 'cuota', 'prob_propia', 'linea', 'cuota_total', 'selecciones'],

  /** Para comparar sin importar mayúsculas, tildes ni espacios sobrantes. */
  plegar(t) {
    return String(t || '').trim().replace(/\s+/g, ' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  },

  /** Campo de texto con desplegable: se puede escribir algo nuevo o elegir de la lista guardada (con desplazamiento). */
  combo(nombre, etiqueta, lista, completo = false) {
    const items = (lista || []).map((n) => `<button type="button" class="combo__item" data-valor="${APP.esc(n)}">${APP.esc(n)}</button>`).join('');
    return `<div class="campo${completo ? ' campo--completo' : ''}"><span>${etiqueta}</span>
      <div class="combo">
        <input name="${nombre}" autocomplete="off" aria-label="${etiqueta}">
        <button type="button" class="combo__flecha" aria-label="Ver la lista guardada"${items ? '' : ' hidden'}><svg viewBox="0 0 12 8" width="12" height="8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m1 1 5 5 5-5"/></svg></button>
        <div class="combo__lista" role="listbox" hidden>${items}</div>
      </div></div>`;
  },

  /** Cambia las opciones de un desplegable ya dibujado (la flecha solo se ve si hay opciones). */
  llenarCombo(combo, lista) {
    const l = combo.querySelector('.combo__lista');
    l.innerHTML = lista.map((n) => `<button type="button" class="combo__item" data-valor="${APP.esc(n)}">${APP.esc(n)}</button>`).join('');
    l.hidden = true;
    combo.classList.remove('abierto');
    combo.querySelector('.combo__flecha').hidden = !lista.length;
  },

  /** Los equipos dependen de la liga: sin liga están bloqueados; con liga se ofrecen los guardados de esa liga. */
  actualizarEquipos(i) {
    const f = this.form;
    const liga = f.elements[`liga_${i}`].value;
    const hayLiga = this.plegar(liga) !== '';
    const equipos = hayLiga ? DATOS.equiposDe(APP.estado.datos, liga.trim()) : [];
    ['local', 'visitante'].forEach((rol) => {
      const campo = f.elements[`equipo_${rol}_${i}`];
      campo.disabled = !hayLiga;
      campo.placeholder = !hayLiga ? 'Primero elige la liga' : (equipos.length ? 'Escribe o elige…' : 'Escribe el equipo…');
      this.llenarCombo(campo.closest('.combo'), equipos);
    });
    f.querySelector(`[data-ayuda-equipos="${i}"]`).textContent = !hayLiga
      ? 'Elige primero la liga para ver sus equipos.'
      : (equipos.length ? `${equipos.length} ${equipos.length === 1 ? 'equipo guardado' : 'equipos guardados'} de esta liga; si es nuevo, escríbelo y se guarda.` : 'Aún no hay equipos guardados de esta liga: se guardarán al registrar.');
  },

  cerrarListas(excepto) {
    this.form.querySelectorAll('.combo').forEach((c) => {
      if (c === excepto) return;
      const l = c.querySelector('.combo__lista');
      if (l) l.hidden = true;
      c.classList.remove('abierto');
    });
  },

  /** Muestra la lista completa (flecha) o la cierra. */
  alternarLista(combo) {
    const lista = combo.querySelector('.combo__lista');
    if (!lista) return;
    if (!lista.hidden) { this.cerrarListas(); return; }
    this.cerrarListas(combo);
    const actual = this.plegar(combo.querySelector('input').value);
    lista.querySelectorAll('.combo__item').forEach((b) => { b.hidden = false; b.classList.toggle('on', actual !== '' && this.plegar(b.dataset.valor) === actual); });
    lista.hidden = false;
    combo.classList.add('abierto');
    const marcado = lista.querySelector('.combo__item.on');
    if (marcado) marcado.scrollIntoView({ block: 'nearest' });
    lista.scrollIntoView({ block: 'nearest' });
  },

  /** Mientras se escribe: filtra la lista y la abre si hay coincidencias (se cierra si ya coincide exacto). */
  filtrarLista(combo) {
    const lista = combo.querySelector('.combo__lista');
    if (!lista) return;
    const q = this.plegar(combo.querySelector('input').value);
    let visibles = 0;
    let exacto = false;
    lista.querySelectorAll('.combo__item').forEach((b) => {
      const n = this.plegar(b.dataset.valor);
      const coincide = q === '' || n.includes(q);
      b.hidden = !coincide;
      b.classList.toggle('on', q !== '' && n === q);
      if (coincide) visibles += 1;
      if (n === q) exacto = true;
    });
    const abrir = q !== '' && visibles > 0 && !exacto;
    this.cerrarListas(combo);
    lista.hidden = !abrir;
    combo.classList.toggle('abierto', abrir);
  },

  /** Hoy y ayer como «AAAA-MM-DD» (hora local). */
  hoyYAyer() {
    const hoy = DATOS.ahoraLocal().slice(0, 10);
    const d = new Date(`${hoy}T12:00:00`);
    d.setDate(d.getDate() - 1);
    const p = (n) => String(n).padStart(2, '0');
    return { hoy, ayer: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` };
  },

  /** Fichas con los partidos de hoy y ayer: un toque rellena partido, liga y fecha. */
  fichasRecientes(i) {
    if (!this.recientes.length) return '';
    return `<div class="campo--completo" data-recientes="${i}"><div class="etq-mini">Repetir un partido de hoy o ayer</div>
      <div class="fichas fichas--campo">${this.recientes.map((r, k) => `<button type="button" class="ficha ficha--mini" data-reciente="${k}">${APP.esc(r.partido)}</button>`).join('')}</div></div>`;
  },

  bloqueSeleccion(i, ligas) {
    const n = i + 1;
    const mercados = CONFIG.MERCADOS.map((m) => `<option value="${APP.esc(m)}">${APP.esc(m)}</option>`).join('');
    return `<fieldset class="seleccion-bloque" data-i="${i}"${i ? ' hidden' : ''} style="margin:0;border:1px solid var(--borde)">
      <div class="seleccion-bloque__tit">Selección ${n}</div>
      <div class="campos">
        <div class="campos-partido" data-partido-bloque="${i}">
        ${this.fichasRecientes(i)}
        ${this.combo(`liga_${i}`, 'Liga', ligas, true)}
        ${this.combo(`equipo_local_${i}`, 'Equipo local', [], true)}
        ${this.combo(`equipo_visitante_${i}`, 'Equipo visitante', [], true)}
        <div class="campo__ayuda campo--completo" data-ayuda-equipos="${i}" style="margin-top:-6px"></div>
        <div class="campo campo--completo" data-fecha="${i}"><span>Fecha y hora del partido</span>
          <div class="fecha-fila">
            <input type="date" name="fecha_dia_${i}" aria-label="Fecha del partido">
            <input type="time" name="fecha_hora_${i}" aria-label="Hora del partido">
          </div>
          <div class="fecha-atajos">
            <button type="button" class="mini" data-dia="hoy" data-para="${i}">Hoy</button>
            <button type="button" class="mini" data-dia="ayer" data-para="${i}">Ayer</button>
          </div>
        </div>
        </div>
        <label class="campo campo--completo" data-mercado="${i}"><span>Mercado</span><select name="mercado_${i}">${mercados}</select></label>
        <label class="campo" data-linea="${i}" hidden><span>Línea <small class="campo__ayuda">(número)</small></span><input name="linea_${i}" placeholder="2.5" inputmode="decimal" autocomplete="off"></label>
        <div class="campo campo--completo" data-aplica="${i}" hidden><span>¿A quién aplica?</span>
          <div class="segmentos" role="radiogroup" aria-label="A quién aplica">
            <label><input type="radio" name="aplica_${i}" value="total" checked>Total</label>
            <label><input type="radio" name="aplica_${i}" value="local">Local</label>
            <label><input type="radio" name="aplica_${i}" value="visitante">Visitante</label>
          </div>
        </div>
        <label class="campo campo--completo" data-sel-lista="${i}"><span>Selección</span><select name="seleccion_${i}"></select></label>
        <label class="campo campo--completo" data-sel-libre="${i}" hidden><span>Selección</span><input name="seleccion_libre_${i}" placeholder="Haaland marca, Jugador X más de 1 tiro…" autocomplete="off"></label>
        <div class="campo__ayuda campo--completo" data-ayuda-sel="${i}" style="margin-top:-6px"></div>
        <label class="campo" data-cuota="${i}"><span>Cuota</span><input name="cuota_${i}" placeholder="1,85" inputmode="decimal" autocomplete="off"></label>
        <label class="campo" data-prob="${i}"><span>Prob. propia % <small class="campo__ayuda">(opcional)</small></span><input name="prob_propia_${i}" placeholder="58" inputmode="decimal" autocomplete="off"></label>
        <div class="campo__ayuda campo--completo" data-prob-ref="${i}" style="margin-top:-6px"></div>
        <details class="plegable campo--completo"><summary>Nota <small>(opcional)</small></summary>
          <div class="campo" style="margin-top:8px"><input name="nota_${i}" aria-label="Nota" autocomplete="off"></div>
        </details>
      </div>
    </fieldset>`;
  },

  abrir() {
    const d = APP.estado.datos;
    const casas = DATOS.catalogoDe(d, 'casas');
    const ligas = DATOS.catalogoDe(d, 'ligas');
    const ahora = DATOS.ahoraLocal();
    const opciones = (lista, elegida) => lista.map((x) => `<option value="${APP.esc(x)}"${x === elegida ? ' selected' : ''}>${APP.esc(x)}</option>`).join('');
    const radiosConfianza = [1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="confianza" value="${n}"${n === 3 ? ' checked' : ''}>${n}</label>`).join('');
    // la fuente se recuerda: la de la última apuesta registrada
    const ultimaFuente = APP.estado.lista.length ? APP.estado.lista[0].fuente : null;
    const tipsters = DATOS.catalogoDe(d, 'tipsters');
    const conTipster = APP.estado.lista.find((a) => a.tipster);
    const ultimoTipster = conTipster ? REGLAS.resolverAlias(conTipster.tipster, d.ajustes.alias_tipsters) : '';
    // si hoy ya hay una pérdida, el estado emocional se pregunta a la vista (no plegado)
    const perdidaHoy = APP.estado.lista.some((a) => a.fecha_hora.slice(0, 10) === ahora.slice(0, 10) && a.estado === 'perdida');
    const campoEmocion = `<label class="campo"><span>Estado emocional</span><select name="estado_emocional">${opciones(CONFIG.EMOCIONES)}</select>${perdidaHoy ? '<span class="campo__ayuda">Hoy ya tuviste una pérdida: anota cómo estás.</span>' : ''}</label>`;
    this.validando = false;
    this.stakeManual = false;
    this.captura = null;
    this.cantidad = 1;
    this.ligas = ligas;
    this.recientes = REGLAS.partidosRecientes(APP.estado.lista, ahora);
    const el = HOJA.abrir(`
      <h2 class="hoja__tit">Registrar apuesta</h2>
      <p class="hoja__sub">Se guarda con la hora actual (<b>${APP.fechaHora(ahora)}</b>). Una vez registrada no se edita: solo se liquida.</p>
      <form id="form-apuesta" class="hoja__cuerpo" novalidate autocomplete="off">
        <div class="mensajes" id="ap-bloqueos"></div>
        <div class="segmentos" role="radiogroup" aria-label="Tipo">
          <label><input type="radio" name="tipo" value="simple" checked>Simple</label>
          <label><input type="radio" name="tipo" value="combinada">Combinada</label>
          <label><input type="radio" name="tipo" value="builder">Mismo partido</label>
        </div>
        <div class="hoja__cuerpo" id="ap-selecciones">${this.bloqueSeleccion(0, ligas)}${this.bloqueSeleccion(1, ligas)}</div>
        <div class="hoja__pie" id="ap-acciones-sel" hidden style="margin-top:0;flex-wrap:wrap">
          <button class="boton" type="button" id="ap-mas-sel">+ Añadir selección</button>
          <button class="boton" type="button" id="ap-menos-sel" hidden>Quitar la última</button>
        </div>
        <label class="campo" id="ap-builder" hidden><span>Cuota total del Bet Builder</span><input name="cuota_total_bb" placeholder="2,22" inputmode="decimal" autocomplete="off"><span class="campo__ayuda">Es la cuota única que da la casa para todo el conjunto (no el producto de cada mercado). Se liquida mercado por mercado.</span></label>
        <div class="campos">
          ${this.combo('casa', 'Casa', casas)}
          <label class="campo"><span>Stake <small class="campo__ayuda" id="ap-stake-modo">(automático)</small></span><input name="stake" placeholder="0,00" inputmode="decimal" autocomplete="off"></label>
          <div class="campo campo--completo" style="gap:4px;margin-top:-4px">
            <span class="campo__ayuda" id="ap-stake-pct"></span>
            <span class="campo__ayuda" id="ap-stake-ayuda"></span>
            <button class="mini mini--suave" type="button" data-stake-auto hidden style="justify-self:start;padding-left:0">Volver al stake automático</button>
          </div>
        </div>
        <div class="vivo" id="ap-vivo"></div>
        <div class="campo__ayuda" id="ap-prob-ref" hidden style="margin-top:-6px"></div>
        ${perdidaHoy ? campoEmocion : ''}
        <details class="plegable plegable--caja" id="ap-mas"${ultimaFuente === 'tipster' ? ' open' : ''}>
          <summary>Más detalles <small>fuente, confianza, captura</small></summary>
          <div class="hoja__cuerpo" style="margin-top:12px">
            <label class="campo"><span>Fuente</span><select name="fuente">${opciones(CONFIG.FUENTES, ultimaFuente)}</select></label>
            <div id="ap-tipster" hidden>${this.combo('tipster', 'Tipster', tipsters, true)}</div>
            ${perdidaHoy ? '' : campoEmocion}
            <div class="campo"><span>Confianza (1–5)</span><div class="segmentos" role="radiogroup">${radiosConfianza}</div></div>
            <label class="campo campo--completo"><span>Captura del boleto <small class="campo__ayuda">(opcional)</small></span><input type="file" name="archivo_captura" accept="image/*"></label>
            <img id="ap-captura-vista" class="miniatura" alt="Vista previa de la captura" hidden>
          </div>
        </details>
        <label class="interruptor"><span>Intento recuperar una pérdida</span><input type="checkbox" name="recuperando"></label>
        <div class="mensajes" id="ap-mensajes"></div>
        <div class="hoja__pie">
          <button class="boton" type="button" data-cerrar>Cancelar</button>
          <button class="boton boton--principal" type="submit" id="ap-guardar">Registrar</button>
        </div>
      </form>`, () => { this.form = null; });
    this.form = el.querySelector('#form-apuesta');
    this.enlazar(el);
    this.form.querySelectorAll('[data-i]').forEach((b) => { const i = Number(b.dataset.i); this.aplicarMercado(i); this.actualizarEquipos(i); });
    if (ultimaFuente === 'tipster' && ultimoTipster) this.form.elements.tipster.value = ultimoTipster;
    this.sincronizarTipster();
    this.sincronizar();
    this.actualizar();
  },

  /** Adapta «Selección», «Línea» y «A quién aplica» al mercado elegido (desplegable de opciones, o texto libre en «otro»). */
  aplicarMercado(i) {
    const f = this.form;
    const guia = CONFIG.MERCADOS_GUIA[f.elements[`mercado_${i}`].value] || { opciones: null, ayuda: '' };
    const select = f.elements[`seleccion_${i}`];
    if (guia.opciones) {
      const actual = select.value;
      select.innerHTML = `<option value="">Elige…</option>${guia.opciones.map((o) => `<option value="${APP.esc(o)}">${APP.esc(o)}</option>`).join('')}`;
      if (guia.opciones.includes(actual)) select.value = actual;
    }
    f.querySelector(`[data-sel-lista="${i}"]`).hidden = !guia.opciones;
    f.querySelector(`[data-sel-libre="${i}"]`).hidden = !!guia.opciones;
    const pideLinea = !!guia.linea;
    f.querySelector(`[data-linea="${i}"]`).hidden = !pideLinea;
    f.querySelector(`[data-mercado="${i}"]`).classList.toggle('campo--completo', !pideLinea);
    if (pideLinea) f.elements[`linea_${i}`].placeholder = guia.linea; else f.elements[`linea_${i}`].value = '';
    f.querySelector(`[data-aplica="${i}"]`).hidden = !guia.aplicaA;
    if (!guia.aplicaA) f.elements[`aplica_${i}`].value = 'total';
    f.querySelector(`[data-ayuda-sel="${i}"]`).textContent = guia.ayuda || '';
  },

  /** El nombre del tipster solo se pide cuando la fuente es «tipster». */
  sincronizarTipster() {
    const f = this.form;
    const es = f.elements.fuente.value === 'tipster';
    f.querySelector('#ap-tipster').hidden = !es;
    this.llenarCombo(f.elements.tipster.closest('.combo'), es ? DATOS.catalogoDe(APP.estado.datos, 'tipsters') : []);
  },

  /** Muestra solo las selecciones en uso y los botones de añadir/quitar según el tipo. */
  sincronizar() {
    const f = this.form;
    const tipo = f.elements.tipo.value;
    const builder = tipo === 'builder';
    const varias = builder || tipo === 'combinada';
    if (!varias) this.cantidad = 1;
    else this.cantidad = Math.min(Math.max(this.cantidad, 2), this.maximo());
    f.querySelectorAll('[data-i]').forEach((b) => { b.hidden = Number(b.dataset.i) >= this.cantidad; });
    // en un Bet Builder el partido se pide una sola vez (en el primer bloque) y la cuota es una sola
    f.querySelectorAll('[data-partido-bloque]').forEach((p) => { p.hidden = builder && Number(p.dataset.partidoBloque) > 0; });
    f.querySelectorAll('[data-cuota]').forEach((c) => { c.hidden = builder; });
    f.querySelectorAll('[data-prob]').forEach((c) => c.classList.toggle('campo--completo', builder));
    f.querySelector('#ap-builder').hidden = !builder;
    f.querySelector('#ap-acciones-sel').hidden = !varias;
    f.querySelector('#ap-mas-sel').disabled = this.cantidad >= this.maximo();
    f.querySelector('#ap-mas-sel').textContent = builder ? '+ Añadir mercado' : '+ Añadir selección';
    f.querySelector('#ap-menos-sel').hidden = this.cantidad <= 2;
    f.querySelectorAll('[data-i] .seleccion-bloque__tit').forEach((t) => {
      const i = Number(t.closest('[data-i]').dataset.i);
      t.textContent = builder
        ? (i === 0 ? `Partido y mercado 1 de ${this.cantidad}` : `Mercado ${i + 1} de ${this.cantidad}`)
        : (this.cantidad > 1 ? `Selección ${i + 1} de ${this.cantidad}` : 'Selección');
    });
  },

  /** Máximo de selecciones: 10 en una combinada, 3 mercados en un Bet Builder. */
  maximo() {
    return this.form.elements.tipo.value === 'builder' ? REGLAS.LIMITE_BUILDER : REGLAS.LIMITE_SELECCIONES;
  },

  añadirSeleccion() {
    if (this.cantidad >= this.maximo()) return;
    const f = this.form;
    const i = this.cantidad;
    if (!f.querySelector(`[data-i="${i}"]`)) f.querySelector('#ap-selecciones').insertAdjacentHTML('beforeend', this.bloqueSeleccion(i, this.ligas));
    this.aplicarMercado(i);
    this.actualizarEquipos(i);
    this.cantidad += 1;
    this.sincronizar();
    this.actualizar();
    const bloque = f.querySelector(`[data-i="${i}"]`);
    bloque.scrollIntoView({ behavior: APP.reducirMovimiento() ? 'auto' : 'smooth', block: 'start' });
    if (!('ontouchstart' in window)) f.elements[`liga_${i}`].focus();
  },

  /** Quita la última selección y vacía sus campos (las dos primeras de una combinada no se quitan). */
  quitarSeleccion() {
    if (this.cantidad <= 2) return;
    const f = this.form;
    const bloque = f.querySelector(`[data-i="${this.cantidad - 1}"]`);
    bloque.querySelectorAll('input, select').forEach((c) => {
      if (c.tagName === 'SELECT') c.selectedIndex = 0;
      else if (c.type === 'radio') c.checked = c.value === 'total';
      else c.value = '';
    });
    this.aplicarMercado(this.cantidad - 1);
    this.actualizarEquipos(this.cantidad - 1);
    this.cantidad -= 1;
    this.sincronizar();
    this.actualizar();
  },

  /** Rellena partido, liga y fecha de una selección con un partido reciente. */
  usarReciente(i, r) {
    const f = this.form;
    const poner = (nombre, valor) => {
      const c = f.elements[nombre];
      c.value = valor;
      c.dispatchEvent(new Event('input', { bubbles: true }));
    };
    poner(`liga_${i}`, r.liga || '');
    poner(`equipo_local_${i}`, r.equipo_local || '');
    poner(`equipo_visitante_${i}`, r.equipo_visitante || '');
    const [dia, hora] = String(r.fecha_partido || '').split('T');
    poner(`fecha_dia_${i}`, dia || '');
    poner(`fecha_hora_${i}`, hora || '');
    this.cerrarListas();
  },

  enlazar(el) {
    const f = this.form;
    f.addEventListener('input', (e) => {
      if (e.target.name === 'stake') this.stakeManual = true;
      const mLiga = /^liga_(\d+)$/.exec(e.target.name || '');
      if (mLiga) this.actualizarEquipos(Number(mLiga[1]));
      const combo = e.target.closest && e.target.closest('.combo');
      if (combo) this.filtrarLista(combo);
      this.actualizar();
    });
    f.addEventListener('click', (e) => {
      const dia = e.target.closest('[data-dia]');
      if (dia) {
        const { hoy, ayer } = this.hoyYAyer();
        const campo = f.elements[`fecha_dia_${dia.dataset.para}`];
        campo.value = dia.dataset.dia === 'hoy' ? hoy : ayer;
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      const rec = e.target.closest('[data-reciente]');
      if (rec) {
        this.usarReciente(Number(rec.closest('[data-i]').dataset.i), this.recientes[Number(rec.dataset.reciente)]);
        return;
      }
      const flecha = e.target.closest('.combo__flecha');
      if (flecha) { this.alternarLista(flecha.closest('.combo')); return; }
      const item = e.target.closest('.combo__item');
      if (item) {
        const campo = item.closest('.combo').querySelector('input');
        campo.value = item.dataset.valor;
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        this.cerrarListas();
        return;
      }
      if (!e.target.closest('.combo')) this.cerrarListas();
    });
    f.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && f.querySelector('.combo__lista:not([hidden])')) { e.stopPropagation(); this.cerrarListas(); }
    });
    el.querySelector('[data-stake-auto]').addEventListener('click', () => { this.stakeManual = false; this.actualizar(); });
    f.addEventListener('change', (e) => {
      const m = /^mercado_(\d+)$/.exec(e.target.name || '');
      if (m) this.aplicarMercado(Number(m[1]));
      if (e.target.name === 'fuente') this.sincronizarTipster();
      this.sincronizar();
      this.actualizar();
    });
    el.querySelector('#ap-mas-sel').addEventListener('click', () => this.añadirSeleccion());
    el.querySelector('#ap-menos-sel').addEventListener('click', () => this.quitarSeleccion());
    f.addEventListener('submit', (e) => { e.preventDefault(); this.guardar(); });
    el.querySelector('[data-cerrar]').addEventListener('click', () => HOJA.cerrar());
    f.elements.archivo_captura.addEventListener('change', async (e) => {
      const vista = f.querySelector('#ap-captura-vista');
      const archivo = e.target.files && e.target.files[0];
      this.captura = null;
      vista.hidden = true;
      if (!archivo) return;
      try {
        this.captura = await this.comprimirImagen(archivo);
        vista.src = this.captura;
        vista.hidden = false;
      } catch (err) { APP.aviso('No se pudo leer la imagen'); }
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-levantar]');
      if (b) this.levantar(b.dataset.levantar);
    });
  },

  /** Reduce la foto a 1280 px de lado mayor y JPEG para que ocupe poco (~100–200 KB). */
  comprimirImagen(archivo) {
    return new Promise((resolver, rechazar) => {
      const url = URL.createObjectURL(archivo);
      const img = new Image();
      img.onload = () => {
        const escala = Math.min(1, 1280 / Math.max(img.width, img.height));
        const lienzo = document.createElement('canvas');
        lienzo.width = Math.round(img.width * escala);
        lienzo.height = Math.round(img.height * escala);
        lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
        URL.revokeObjectURL(url);
        resolver(lienzo.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error('imagen no válida')); };
      img.src = url;
    });
  },

  /** La línea se muestra y se guarda como número con punto: «2,5» → «2.5». */
  lineaTexto(t) {
    const n = CALCULOS.leerNumero(t);
    return Number.isFinite(n) ? String(n) : String(t || '').trim();
  },

  /** Lee el formulario como borrador numérico. */
  leer() {
    const f = this.form;
    const g = (n) => (f.elements[n] ? f.elements[n].value : '');
    const num = (n) => { const x = CALCULOS.leerNumero(g(n)); return Number.isFinite(x) ? CALCULOS.redondear2(x) : NaN; };
    const cantidad = this.cantidad;
    const builder = f.elements.tipo.value === 'builder';
    const selecciones = [];
    for (let i = 0; i < cantidad; i += 1) {
      const guia = CONFIG.MERCADOS_GUIA[g(`mercado_${i}`)] || {};
      const o = builder ? 0 : i; // origen de los datos del partido
      const dia = g(`fecha_dia_${o}`);
      const hora = g(`fecha_hora_${o}`);
      const sel = {
        partido: g(`equipo_local_${o}`).trim() && g(`equipo_visitante_${o}`).trim() ? `${g(`equipo_local_${o}`).trim()} vs ${g(`equipo_visitante_${o}`).trim()}` : '',
        equipo_local: g(`equipo_local_${o}`).trim(), equipo_visitante: g(`equipo_visitante_${o}`).trim(), liga: g(`liga_${o}`), fecha_partido: dia && hora ? `${dia}T${hora}` : '', mercado: g(`mercado_${i}`),
        seleccion: g(`mercado_${i}`) === 'otro' ? g(`seleccion_libre_${i}`) : g(`seleccion_${i}`),
        linea: guia.linea ? this.lineaTexto(g(`linea_${i}`)) : '', cuota: builder ? null : num(`cuota_${i}`), prob_propia: g(`prob_propia_${i}`), nota: g(`nota_${i}`),
      };
      if (guia.aplicaA) sel.aplica_a = g(`aplica_${i}`) || 'total';
      selecciones.push(sel);
    }
    return {
      casa: g('casa'), stake: num('stake'), fuente: g('fuente'), tipster: g('fuente') === 'tipster' ? g('tipster').trim() : '',
      estado_emocional: g('estado_emocional'),
      confianza: Number(g('confianza')), recuperando_perdida: f.elements.recuperando.checked, selecciones,
      ...(builder ? { tipo: 'builder', cuota_total: num('cuota_total_bb') } : {}),
      captura: this.captura || null,
    };
  },

  contexto() {
    return Object.assign({}, APP.estado.ctx, { ahora: DATOS.ahoraLocal() });
  },

  /** Probabilidad conjunta propia (0–1) si todas las selecciones tienen la suya; si no, null. */
  probConjunta(b) {
    const probs = b.selecciones.map((s) => CALCULOS.leerNumero(s.prob_propia));
    return probs.every((p) => p > 0 && p < 100) ? probs.reduce((a, p) => a * (p / 100), 1) : null;
  },

  /** Stake automático (si no está en modo manual), su explicación y qué porcentaje de la banca supone. */
  autoStake() {
    const f = this.form;
    const ctx = this.contexto();
    const sit = REGLAS.situacion(ctx);
    const ayuda = f.querySelector('#ap-stake-ayuda');
    const pct = f.querySelector('#ap-stake-pct');
    f.querySelector('#ap-stake-modo').textContent = this.stakeManual ? '(manual)' : '(automático)';
    f.querySelector('[data-stake-auto]').hidden = !this.stakeManual;

    const b = this.leer();
    const builder = b.tipo === 'builder';
    const conCuotas = builder ? Number.isFinite(b.cuota_total) : b.selecciones.every((s) => Number.isFinite(s.cuota));
    const sug = conCuotas
      ? CALCULOS.stakeSugerido({
        bancaActual: sit.bancaActual, stakeMax: sit.stakeMax, confianza: b.confianza,
        probFraccion: builder ? null : this.probConjunta(b), // las probabilidades de un Bet Builder no se multiplican (están correlacionadas)
        cuotaTotal: builder ? b.cuota_total : CALCULOS.cuotaCombinada(b.selecciones.map((s) => s.cuota)),
      })
      : null;
    const metodo = sug ? {
      kelly: `¼ Kelly a partir de tu probabilidad (máximo ${APP.dinero(sit.stakeMax)})`,
      confianza: `${b.confianza}/5 del stake máximo (${APP.dinero(sit.stakeMax)}); con tu probabilidad propia usaría Kelly`,
      sin_ventaja: `según tu probabilidad no hay ventaja (EV ≤ 0): ${b.confianza}/5 del máximo; piénsalo dos veces`,
      ninguno: 'no hay stake permitido',
    }[sug.metodo] : '';

    if (!this.stakeManual) {
      if (!sug) {
        f.elements.stake.value = '';
        ayuda.textContent = 'Indica la cuota y se calcula el stake solo.';
      } else {
        f.elements.stake.value = sug.stake > 0 ? sug.stake.toFixed(2).replace('.', ',') : '';
        ayuda.textContent = `Calculado: ${metodo}.`;
      }
    } else {
      const sugerido = sug && sug.stake > 0 ? ` Sugerido: ${APP.dinero(sug.stake)} (${metodo.split(' (')[0].split(';')[0]}).` : '';
      ayuda.textContent = `Stake escrito por ti.${sugerido} Máximo permitido: ${APP.dinero(sit.stakeMax)}.`;
    }

    // porcentaje de la banca actual que supone el stake
    const stake = CALCULOS.leerNumero(f.elements.stake.value);
    if (Number.isFinite(stake) && stake > 0 && sit.bancaActual > 0) {
      const p = stake / sit.bancaActual;
      pct.textContent = `${APP.dinero(stake)} = ${APP.pct(p, 1)} de la banca actual (${APP.dinero(sit.bancaActual)}).`;
      pct.classList.toggle('texto-aviso', p * 100 > ctx.config.stake_max_pct + 1e-9);
    } else {
      pct.textContent = '';
      pct.classList.remove('texto-aviso');
    }
  },

  actualizar() {
    this.autoStake();
    const b = this.leer();
    const ev = REGLAS.evaluarApuesta(b, this.contexto());

    // resumen en vivo
    const builder = b.tipo === 'builder';
    const cuotas = b.selecciones.map((s) => s.cuota);
    const conCuotas = builder ? Number.isFinite(b.cuota_total) : cuotas.every(Number.isFinite);
    const total = conCuotas ? (builder ? b.cuota_total : CALCULOS.cuotaCombinada(cuotas)) : null;
    const retorno = conCuotas && b.stake > 0 ? CALCULOS.retornoPotencial(b.stake, total) : null;
    const impl = conCuotas ? CALCULOS.probImplicita(total) : null;
    const valor = builder ? null : b.selecciones.length === 1
      ? CALCULOS.ev(b.selecciones[0].prob_propia, b.selecciones[0].cuota)
      : (conCuotas ? CALCULOS.evCombinada(b.selecciones) : null);
    const dato = (etq, val, cls = '') => `<div class="dato"><div class="dato__etq">${etq}</div><div class="dato__val ${cls}">${val}</div></div>`;
    this.form.querySelector('#ap-vivo').innerHTML =
      dato('Cuota total', total ? APP.cuota(total) : '—') + dato('Retorno pot.', retorno != null ? APP.dinero(retorno) : '—') +
      dato('Prob. implícita', impl != null ? APP.pct(impl) : '—') + dato('EV', valor != null ? APP.pctSigno(valor) : '—', valor != null ? APP.clase(valor) : 'suave');

    // referencia de probabilidad: lo que implica cada cuota y, en una combinada, tu probabilidad conjunta frente a la de la cuota total
    b.selecciones.forEach((s, i) => {
      const el = this.form.querySelector(`[data-prob-ref="${i}"]`);
      if (el) el.textContent = Number.isFinite(s.cuota) && s.cuota > 1 ? `La cuota implica ${APP.pct(1 / s.cuota, 0)}.` : '';
    });
    const refConjunta = this.form.querySelector('#ap-prob-ref');
    const conj = b.selecciones.length > 1 && conCuotas && !builder ? this.probConjunta(b) : null;
    refConjunta.hidden = conj === null;
    if (conj !== null) {
      refConjunta.textContent = `Tu probabilidad conjunta: ${APP.pct(conj, 0)} frente a ${APP.pct(impl, 0)} que implica la cuota total (EV ${APP.pctSigno(valor)}).`;
    }

    // mensajes de reglas
    const errores = ev.errores.filter((e) => this.validando || !this.CODIGOS_CAMPO.includes(e.codigo));
    const hayBloqueoRegla = ev.errores.some((e) => !this.CODIGOS_CAMPO.includes(e.codigo));
    const boton = (e) => (e.levantable
      ? `<div class="mensaje__acc"><button class="mini mini--ambar" type="button" data-levantar="${e.codigo}">Levantar bloqueo…</button></div>` : '');
    const bloqueos = errores.filter((e) => e.levantable).map((e) => APP.mensaje('error', APP.esc(e.mensaje), boton(e))).join('');
    const otros = errores.filter((e) => !e.levantable).map((e) => APP.mensaje('error', APP.esc(e.mensaje))).join('')
      + ev.avisos.map((a) => APP.mensaje('aviso', APP.esc(a.mensaje))).join('');
    this.form.querySelector('#ap-bloqueos').innerHTML = bloqueos;
    this.form.querySelector('#ap-mensajes').innerHTML = otros;
    this.form.querySelector('#ap-guardar').disabled = hayBloqueoRegla;
    return Object.assign({ borrador: b }, ev);
  },

  async levantar(regla) {
    const textos = {
      perdida_mensual: 'Llegaste al límite de pérdida que tú mismo fijaste para este mes. Si lo levantas, podrás seguir apostando y perder más de lo que decidiste tolerar. Queda anotado en el registro de cambios y vale solo para este mes.',
      max_apuestas_dia: 'Alcanzaste el máximo de apuestas por día que fijaste. Si lo levantas podrás registrar más hoy. Queda anotado en el registro de cambios y vale solo para hoy.',
      max_selecciones: 'Tu regla limita las selecciones por combinada. Si la levantas podrás registrar combinadas más largas (hasta 10 selecciones). Cada selección extra reduce mucho la probabilidad de acertar. Queda anotado en el registro de cambios y vale solo para hoy. Para cambiarla de forma permanente, edita el parámetro en Ajustes (rige desde el mes siguiente).',
    };
    // costo de los bloqueos que ya levantaste este mes
    const costo = REPORTES.costoBloqueos(APP.estado.datos.log, APP.estado.lista, APP.estado.sit.mes);
    const historial = costo.n
      ? `<br><br><b>Este mes ya levantaste ${costo.n} ${costo.n === 1 ? 'bloqueo' : 'bloqueos'}.</b> Las apuestas registradas después suman ${APP.dinero(costo.apostado)} apostados (neto ${APP.dineroSigno(costo.neto)}).`
      : '<br><br>Este sería el primer bloqueo que levantas este mes.';
    const ok = await DIALOGO.confirmar({
      titulo: '¿Levantar el bloqueo?', mensaje: `${textos[regla]}${historial}`, aceptar: 'Levantar bloqueo', cancelar: 'Mantener bloqueo', peligro: true,
    });
    if (!ok) return;
    await APP.db.levantarBloqueo(regla);
    await APP.refrescar();
    if (this.form) this.actualizar();
    APP.aviso('Bloqueo levantado y registrado');
  },

  async guardar() {
    this.validando = true;
    const r = this.actualizar();
    if (!r.ok) {
      const primero = this.form.querySelector('.mensaje--error');
      if (primero) primero.scrollIntoView({ behavior: APP.reducirMovimiento() ? 'auto' : 'smooth', block: 'center' });
      return;
    }
    const b = r.borrador;
    const builder = b.tipo === 'builder';
    const total = builder ? b.cuota_total : CALCULOS.cuotaCombinada(b.selecciones.map((s) => s.cuota));
    const lineas = builder
      ? `${APP.esc(b.selecciones[0].partido)}<br>${b.selecciones.map((s) => `• ${APP.esc(APP.textoLeg(s))}`).join('<br>')}`
      : b.selecciones.map((s) => `• ${APP.esc(s.partido)} — ${APP.esc(APP.textoSeleccion(s))} @${APP.cuota(s.cuota)}`).join('<br>');
    const avisos = r.avisos.map((a) => APP.mensaje('aviso', APP.esc(a.mensaje))).join('');
    const ok = await DIALOGO.confirmar({
      titulo: '¿Registrar esta apuesta?',
      mensaje: `<b>${builder ? `Bet Builder de ${b.selecciones.length} mercados` : b.selecciones.length === 1 ? 'Simple' : b.selecciones.length === 2 ? 'Doble' : `Combinada de ${b.selecciones.length}`}</b> · ${APP.esc(b.casa)}<br>${lineas}<br><br>
        Stake <b>${APP.dinero(b.stake)}</b> · cuota total <b>${APP.cuota(total)}</b> · retorno potencial <b>${APP.dinero(CALCULOS.retornoPotencial(b.stake, total))}</b>
        <div class="mensajes" style="margin-top:12px">${avisos}</div>
        <p style="margin-top:12px">Después de registrarla no podrás editar la cuota, el stake, la hora ni las selecciones.</p>`,
      aceptar: 'Registrar',
    });
    if (!ok) return;
    const boton = this.form.querySelector('#ap-guardar');
    boton.disabled = true;
    try {
      await APP.db.registrarApuesta(b);
      HOJA.cerrar();
      await APP.refrescar();
      APP.aviso('Apuesta registrada');
    } catch (e) {
      boton.disabled = false;
      if (e instanceof DATOS.ErrorReglas) { await APP.refrescar(); this.actualizar(); } else APP.aviso(e.message);
    }
  },
};

APP.acciones.registrar = () => HOJA_APUESTA.abrir();
