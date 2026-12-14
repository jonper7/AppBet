/* vista_ajustes.js — parámetros (rigen desde el mes siguiente), bloqueos levantados, registro de cambios y datos. */
APP.vistas.ajustes = {
  CAMPOS: [
    ['banca_mensual', 'Banca mensual', 'decimal'],
    ['stake_max_pct', 'Stake máximo (% de la banca)', 'decimal'],
    ['perdida_max_pct', 'Pérdida máxima mensual (%)', 'decimal'],
    ['max_selecciones', 'Selecciones por combinada (máx. 10)', 'numeric'],
    ['cuota_min', 'Cuota total mínima (combinadas)', 'decimal'],
    ['max_apuestas_dia', 'Apuestas por día', 'numeric'],
    ['perdidas_seguidas_pausa', 'Pérdidas seguidas para pausa', 'numeric'],
  ],

  /** Texto de un parámetro: dinero, cuota o porcentaje según corresponda. */
  formato(k, v) {
    if (k === 'banca_mensual') return APP.dinero(v);
    if (k === 'cuota_min') return APP.cuota(v);
    if (k.endsWith('_pct')) return `${String(v).replace('.', ',')} %`;
    return String(v);
  },

  pintar(el) {
    const { ctx, sit, datos } = APP.estado;
    const cfg = ctx.config;
    const siguiente = REGLAS.mesSiguiente(sit.mes);
    const proxima = REGLAS.configVigente(datos.config, siguiente);
    const infoActual = REGLAS.infoConfig(datos.config, sit.mes);
    const infoSig = REGLAS.infoConfig(datos.config, siguiente);
    const hayPropia = infoSig.vigente_desde === siguiente;
    const costo = REPORTES.costoBloqueos(datos.log, APP.estado.lista, sit.mes);
    const avisoVersiones = infoActual.versiones > 1
      ? `<div class="mensajes" style="margin-top:12px">${APP.mensaje('aviso', `Hay ${infoActual.versiones} versiones guardadas de los parámetros de ${APP.nombreMes(sit.mes)} (suele pasar al importar una copia o abrir la app en otro dispositivo). Se usa siempre la misma: la que tú guardaste y, si hay varias, la más reciente${infoActual.elegida.creada_en ? ` (${APP.esc(APP.fechaHora(infoActual.elegida.creada_en))})` : ''}. Al guardar para el mes siguiente solo se crea una versión.`)}</div>`
      : '';
    const lineaCosto = costo.n
      ? `<p class="bloque__sub" style="margin-top:12px">Este mes levantaste <b>${costo.n}</b> ${costo.n === 1 ? 'bloqueo' : 'bloqueos'}; las apuestas registradas después suman <b>${APP.dinero(costo.apostado)}</b> apostados (neto ${APP.dineroSigno(costo.neto)}).</p>`
      : '';
    const levantados = (datos.ajustes.overrides || []).filter((o) => o.periodo === sit.mes || o.periodo === sit.dia);
    const vigentes = this.CAMPOS.map(([k, etq]) => `<div class="dato"><div class="dato__etq">${etq}</div><div class="dato__val num">${this.formato(k, cfg[k])}</div></div>`).join('');
    const campos = this.CAMPOS.map(([k, etq, modo]) =>
      `<label class="campo ${k === 'banca_mensual' ? 'campo--completo' : ''}"><span>${etq}</span><input name="${k}" value="${APP.esc(k === 'cuota_min' ? APP.cuota(proxima[k]) : String(proxima[k]).replace('.', ','))}" inputmode="${modo}" autocomplete="off"></label>`).join('');
    const bloqueos = levantados.map((o) => `
      <div class="regla" style="grid-template-columns:1fr auto;align-items:center">
        <div><div class="regla__tit">${({ perdida_mensual: 'Pérdida mensual', max_apuestas_dia: 'Apuestas por día', max_selecciones: 'Selecciones por combinada' })[o.regla] || o.regla}</div><div class="regla__det">Levantado para ${o.periodo}</div></div>
        <button class="mini mini--rojo" type="button" data-accion="reactivar" data-regla="${o.regla}">Reactivar</button>
      </div>`).join('');
    const ultima = datos.ajustes.ultima_exportacion || null;
    const respaldos = Object.entries(datos.ajustes).filter(([k]) => k.startsWith('respaldo_'))
      .map(([k, v]) => ({ ranura: k, fecha: v.fecha, apuestas: v.copia.apuestas.length }))
      .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    const registros = datos.log.slice(0, 15).map((l) => `<div class="registro"><time>${APP.fechaHora(l.fecha_hora)}</time>${APP.esc(APP.textoLog(l))}</div>`).join('')
      || '<div class="registro suave">Aún no hay cambios registrados.</div>';

    el.innerHTML = `
      <header class="vista__cab"><div><div class="vista__sup">Configuración</div><h1 class="vista__titulo">Ajustes</h1></div></header>
      <div class="pila">
        <section class="bloque">
          <div class="bloque__cab"><div><div class="bloque__tit">Parámetros de ${APP.nombreMes(sit.mes)}</div><div class="bloque__sub">No se pueden cambiar a mitad de mes.</div></div><span class="insignia">Rige este mes</span></div>
          <div class="ficha-datos">${vigentes}</div>
          ${avisoVersiones}
        </section>

        <section class="bloque">
          <div class="bloque__cab"><div><div class="bloque__tit">Desde ${APP.nombreMes(siguiente)}</div><div class="bloque__sub">${hayPropia ? 'Ya guardaste cambios para ese mes; puedes ajustarlos (se reemplaza esa versión, no se crea otra).' : 'Sin cambios: se mantienen los actuales.'}</div></div><span class="insignia insignia--ambar">Regirá desde ${APP.nombreMes(siguiente, false)}</span></div>
          <form id="form-config" class="hoja__cuerpo" novalidate>
            <div class="campos">${campos}</div>
            <div id="config-errores" class="mensajes"></div>
            <button class="boton boton--principal boton--ancho" type="submit">Guardar para ${APP.nombreMes(siguiente, false)}</button>
          </form>
        </section>

        ${this.bloqueCatalogo('casas', 'Casas de apuestas', DATOS.catalogoDe(datos, 'casas'), 'Aún no hay casas. Se guardan solas al registrar una apuesta, o añádelas aquí.')}
        ${this.bloqueCatalogo('ligas', 'Ligas', DATOS.catalogoDe(datos, 'ligas'), 'Aún no hay ligas. Se guardan solas al registrar una apuesta, o añádelas aquí.')}
        ${this.bloqueEquipos(datos)}
        ${this.bloqueCatalogo('tipsters', 'Tipsters', DATOS.catalogoDe(datos, 'tipsters'), 'Aún no hay tipsters. Se guardan solos al registrar una apuesta con fuente «tipster», o añádelos aquí.')}

        ${levantados.length || costo.n ? `<section class="bloque"><div class="bloque__cab"><div class="bloque__tit">Bloqueos levantados</div></div>${levantados.length ? `<div class="reglas">${bloqueos}</div>` : ''}${lineaCosto}</section>` : ''}

        <section class="bloque">
          <div class="bloque__cab"><div class="bloque__tit">Registro de cambios</div></div>
          ${registros}
        </section>

        <section class="bloque">
          <div class="bloque__cab"><div><div class="bloque__tit">Copia de seguridad</div><div class="bloque__sub">${ultima ? `Última copia exportada: ${APP.esc(APP.fechaHora(ultima))}` : 'Aún no has exportado ninguna copia'}</div></div></div>
          <div class="mensajes" style="margin-bottom:14px">${APP.mensaje('info', 'Tus datos viven <b>solo en este teléfono</b> (no hay servidor ni cuentas). Exporta la copia JSON con regularidad y guárdala en tu Drive desde el menú compartir.')}</div>
          <div class="pila" style="--hueco:10px">
            <button class="boton boton--principal boton--ancho" type="button" data-accion="exportar_json">Exportar copia (JSON)</button>
            <button class="boton boton--ancho" type="button" data-accion="importar_copia">Importar copia…</button>
            <button class="boton boton--ancho" type="button" data-accion="exportar_csv_todo">Exportar apuestas (CSV)</button>
            <input class="archivo" type="file" id="archivo-copia" accept=".json,application/json,text/plain">
          </div>
          <div class="bloque__tit" style="font-size:1rem;margin:20px 0 4px">Respaldos semanales</div>
          <div class="bloque__sub" style="margin-bottom:8px">Una copia automática cada 7 días dentro de la app (se conservan las 4 últimas). Protegen de errores, pero no de borrar los datos del navegador: exporta también al Drive.</div>
          ${respaldos.length ? respaldos.map((r) => `<div class="regla" style="grid-template-columns:1fr auto;align-items:center"><div><div class="regla__tit">${APP.esc(APP.fechaHora(r.fecha))}</div><div class="regla__det">${r.apuestas} apuestas</div></div><button class="mini" type="button" data-accion="descargar_respaldo" data-ranura="${r.ranura}">Descargar</button></div>`).join('') : '<div class="registro suave">Todavía no hay respaldos: se crea el primero al abrir la app con datos guardados.</div>'}
        </section>

        <section class="bloque">
          <div class="bloque__cab"><div class="bloque__tit">Datos de ejemplo</div></div>
          <p class="bloque__sub" style="margin-bottom:14px">Mira la app con 4 meses de apuestas inventadas, sin tocar tus datos. Se borran al cerrar la pestaña.</p>
          <a class="boton boton--ancho" href="./?demo" style="text-decoration:none">Abrir modo demo</a>
          <p class="bloque__sub" style="margin-top:14px;text-align:center">Registro de Picks · versión ${CONFIG.VERSION}</p>
        </section>
      </div>`;

    el.querySelector('#form-config').addEventListener('submit', (e) => { e.preventDefault(); this.guardar(e.target, siguiente); });
    el.querySelector('#archivo-copia').addEventListener('change', (e) => this.importar(e.target));
    const selLiga = el.querySelector('#eq-liga');
    if (selLiga) selLiga.addEventListener('change', () => { APP.ajustesLiga = selLiga.value; APP.pintar(); });
  },

  /** Lista editable de casas o ligas: lo que se ofrece como fichas al registrar una apuesta. */
  bloqueCatalogo(tipo, titulo, lista, vacio) {
    const filas = lista.map((n, i) => `
      <div class="catalogo__fila"><span class="catalogo__nombre">${APP.esc(n)}</span>
        <span class="catalogo__acc">
          <button class="mini" type="button" data-accion="catalogo_ren" data-tipo="${tipo}" data-i="${i}">Renombrar</button>
          <button class="mini mini--rojo" type="button" data-accion="catalogo_del" data-tipo="${tipo}" data-i="${i}">Quitar</button>
        </span></div>`).join('');
    return `<section class="bloque">
      <div class="bloque__cab"><div><div class="bloque__tit">${titulo}</div><div class="bloque__sub">${lista.length} ${lista.length === 1 ? 'guardada' : 'guardadas'} · se ofrecen al registrar</div></div>
        <button class="mini mini--principal" type="button" data-accion="catalogo_add" data-tipo="${tipo}">+ Añadir</button></div>
      <div class="catalogo">${filas || `<div class="vacio vacio--lista">${vacio}</div>`}</div>
      <p class="bloque__sub" style="margin-top:12px">${tipo === 'tipsters'
        ? 'Los que escribas al registrar se guardan solos. Al renombrar, las apuestas ya registradas no se modifican, pero las estadísticas juntan el nombre antiguo y el nuevo. Si lo renombras con el nombre de otro tipster de la lista, se unen. Quitar solo cambia la lista.'
        : 'Las que escribas al registrar se guardan solas. Renombrar o quitar solo cambia esta lista: las apuestas ya registradas conservan el nombre con que se guardaron.'}</p>
    </section>`;
  },

  /** Equipos de cada liga: lo que se ofrece al elegir esa liga al registrar. */
  bloqueEquipos(datos) {
    const ligas = DATOS.catalogoDe(datos, 'ligas');
    if (!ligas.length) {
      return `<section class="bloque"><div class="bloque__cab"><div><div class="bloque__tit">Equipos por liga</div>
        <div class="bloque__sub">Primero necesitas al menos una liga: se guardan solas al registrar una apuesta, o añádelas arriba.</div></div></div></section>`;
    }
    if (!ligas.includes(APP.ajustesLiga)) APP.ajustesLiga = ligas[0];
    const equipos = DATOS.equiposDe(datos, APP.ajustesLiga);
    const filas = equipos.map((n, i) => `
      <div class="catalogo__fila"><span class="catalogo__nombre">${APP.esc(n)}</span>
        <span class="catalogo__acc">
          <button class="mini" type="button" data-accion="equipo_ren" data-i="${i}">Renombrar</button>
          <button class="mini mini--rojo" type="button" data-accion="equipo_del" data-i="${i}">Quitar</button>
        </span></div>`).join('');
    return `<section class="bloque">
      <div class="bloque__cab"><div><div class="bloque__tit">Equipos por liga</div><div class="bloque__sub">Cada liga guarda sus equipos y los ofrece al elegirla al registrar.</div></div></div>
      <label class="campo"><span>Liga</span><select id="eq-liga">${ligas.map((l) => `<option value="${APP.esc(l)}"${l === APP.ajustesLiga ? ' selected' : ''}>${APP.esc(l)}</option>`).join('')}</select></label>
      <div class="bloque__cab" style="margin:14px 0 6px"><div class="bloque__sub">${equipos.length} ${equipos.length === 1 ? 'equipo guardado' : 'equipos guardados'}</div>
        <button class="mini mini--principal" type="button" data-accion="equipo_add">+ Añadir</button></div>
      <div class="catalogo">${filas || '<div class="vacio vacio--lista">Aún no hay equipos de esta liga. Se guardan solos al registrar una apuesta, o añádelos aquí.</div>'}</div>
      <p class="bloque__sub" style="margin-top:12px">Renombrar o quitar solo cambia esta lista: las apuestas ya registradas conservan el nombre con que se guardaron.</p>
    </section>`;
  },

  /** Lee el archivo elegido y añade a la app lo que le falte (nunca pisa apuestas existentes). */
  async importar(input) {
    const archivo = input.files && input.files[0];
    input.value = '';
    if (!archivo) return;
    let copia;
    try { copia = JSON.parse(await archivo.text()); } catch (e) { APP.aviso('El archivo no es un JSON válido'); return; }
    const n = Array.isArray(copia && copia.apuestas) ? copia.apuestas.length : 0;
    const ok = await DIALOGO.confirmar({
      titulo: '¿Importar esta copia?',
      mensaje: `La copia trae ${n} ${n === 1 ? 'apuesta' : 'apuestas'}. Se añade <b>solo lo que falta</b>: lo que ya tienes no se modifica, y puedes importarla varias veces sin duplicar.`,
      aceptar: 'Importar',
    });
    if (!ok) return;
    try {
      const r = await APP.db.importarCopia(copia);
      await APP.refrescar();
      APP.aviso(`Importadas ${r.apuestas} apuestas, ${r.depositos} movimientos${r.omitidas ? ` (${r.omitidas} ya existían)` : ''}`, { duracion: 6000 });
    } catch (e) { APP.aviso(e.message, { duracion: 6000 }); }
  },

  async guardar(form, siguiente) {
    const params = {};
    this.CAMPOS.forEach(([k]) => { params[k] = form.elements[k].value; });
    const errores = REGLAS.validarConfig(params);
    form.querySelector('#config-errores').innerHTML = errores.map((m) => APP.mensaje('error', APP.esc(m))).join('');
    if (errores.length) return;
    // comparación con lo que rige este mes, marcando los límites que se aflojan
    const cambios = REGLAS.cambiosConfig(APP.estado.ctx.config, params);
    const filas = cambios.map((c) => `<div class="registro"><b>${APP.esc(c.etiqueta)}</b>: ${this.formato(c.clave, c.antes)} → <b class="${c.sube ? 'texto-aviso' : ''}">${this.formato(c.clave, c.despues)}</b>${c.sube ? ' ▲' : ''}</div>`).join('');
    const sube = cambios.some((c) => c.sube);
    const ok = await DIALOGO.confirmar({
      titulo: `¿Guardar para ${APP.nombreMes(siguiente)}?`,
      mensaje: `Los nuevos parámetros regirán desde el mes siguiente y no cambian nada del mes en curso. Queda anotado en el registro de cambios.
        <div style="margin-top:12px">${filas || '<div class="registro suave">No cambia ningún valor respecto a lo que rige este mes.</div>'}</div>
        ${sube ? '<p class="texto-aviso" style="margin-top:12px">Estás subiendo uno o más límites: tendrás más margen para apostar o perder. Hazlo con la cabeza fría, no tras una mala racha.</p>' : ''}`,
      aceptar: 'Guardar',
    });
    if (!ok) return;
    try {
      await APP.db.guardarConfig(params);
      await APP.refrescar();
      APP.aviso(`Parámetros guardados para ${APP.nombreMes(siguiente, false)}`);
    } catch (e) { APP.aviso(e.message); }
  },
};

APP.acciones.reactivar = async (el) => {
  await APP.db.reactivarBloqueo(el.dataset.regla);
  await APP.refrescar();
  APP.aviso('Bloqueo reactivado');
};

APP.acciones.exportar_csv_todo = async () => {
  if (!APP.estado.lista.length) { APP.aviso('Aún no hay apuestas para exportar'); return; }
  const nombre = `picks-${DATOS.ahoraLocal().slice(0, 10)}.csv`;
  const r = await EXPORTAR.entregar(nombre, EXPORTAR.csvApuestas(APP.estado.lista.slice().reverse()));
  if (r !== 'cancelado') APP.aviso(r === 'compartido' ? 'CSV compartido' : `Descargado ${nombre}`);
};

/** Entrega un JSON (copia o respaldo) y anota la fecha de la última exportación. */
APP.entregarCopia = async (copia, nombre) => {
  const r = await EXPORTAR.entregar(nombre, JSON.stringify(copia, null, 1), 'application/json');
  if (r === 'cancelado') return;
  if (!APP.demo) await APP.db.guardarAjuste('ultima_exportacion', DATOS.ahoraLocal());
  await APP.refrescar();
  APP.aviso(r === 'compartido' ? 'Copia compartida' : `Descargado ${nombre}`);
};

APP.acciones.exportar_json = async () => {
  const copia = await APP.db.exportarCopia();
  await APP.entregarCopia(copia, `picks-copia-${DATOS.ahoraLocal().slice(0, 10)}.json`);
};

APP.acciones.importar_copia = () => {
  const input = document.getElementById('archivo-copia');
  if (input) input.click();
};

APP.acciones.descargar_respaldo = async (el) => {
  const r = APP.estado.datos.ajustes[el.dataset.ranura];
  if (r) await APP.entregarCopia(r.copia, `picks-respaldo-${r.fecha}.json`);
};

/** Acciones de las listas de casas y ligas. */
APP.catalogo = {
  etiqueta: (tipo) => (tipo === 'casas' ? 'casa' : tipo === 'tipsters' ? 'tipster' : 'liga'),
  actual: (tipo) => DATOS.catalogoDe(APP.estado.datos, tipo),
  /** Valida que el nombre no exista ya (ignorando mayúsculas y tildes), salvo el elemento que se edita. */
  repetido: (tipo, nombre, omitir) => APP.catalogo.actual(tipo).some((x, i) => i !== omitir && DATOS.plegar(x) === DATOS.plegar(nombre)),
  async guardar(tipo, lista, mensaje) {
    try {
      await APP.db.guardarCatalogo(tipo, lista);
      await APP.refrescar();
      APP.aviso(mensaje);
    } catch (e) { APP.aviso(e.message); }
  },
};

APP.acciones.catalogo_add = async (el) => {
  const tipo = el.dataset.tipo;
  const v = await DIALOGO.formulario({
    titulo: `Añadir ${APP.catalogo.etiqueta(tipo)}`,
    campos: [{ id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true }],
    aceptar: 'Añadir',
    validar: (x) => (APP.catalogo.repetido(tipo, x.nombre, -1) ? { nombre: 'Ya está en la lista.' } : null),
  });
  if (v) await APP.catalogo.guardar(tipo, [...APP.catalogo.actual(tipo), v.nombre], 'Añadida a la lista');
};

APP.acciones.catalogo_ren = async (el) => {
  const tipo = el.dataset.tipo;
  const i = Number(el.dataset.i);
  if (tipo === 'tipsters') { await APP.renombrarTipster(i); return; }
  const lista = APP.catalogo.actual(tipo);
  const v = await DIALOGO.formulario({
    titulo: `Renombrar ${APP.catalogo.etiqueta(tipo)}`,
    mensaje: 'Solo cambia el nombre en la lista. Las apuestas ya registradas no se modifican.',
    campos: [{ id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', valor: lista[i], requerido: true }],
    aceptar: 'Guardar',
    validar: (x) => (APP.catalogo.repetido(tipo, x.nombre, i) ? { nombre: 'Ya está en la lista.' } : null),
  });
  if (v) await APP.catalogo.guardar(tipo, lista.map((n, k) => (k === i ? v.nombre : n)), 'Nombre actualizado');
};

APP.acciones.catalogo_del = async (el) => {
  const tipo = el.dataset.tipo;
  const i = Number(el.dataset.i);
  const lista = APP.catalogo.actual(tipo);
  const ok = await DIALOGO.confirmar({
    titulo: `¿Quitar «${lista[i]}»?`,
    mensaje: 'Se quita solo de la lista que se ofrece al registrar. Las apuestas ya registradas no cambian, y si vuelves a escribirla se guardará de nuevo.',
    aceptar: 'Quitar', peligro: true,
  });
  if (ok) await APP.catalogo.guardar(tipo, lista.filter((_, k) => k !== i), 'Quitada de la lista');
};

/** Acciones de los equipos de la liga elegida en Ajustes. */
APP.ajustesLiga = null;
APP.equipos = {
  actual: () => DATOS.equiposDe(APP.estado.datos, APP.ajustesLiga),
  repetido: (nombre, omitir) => APP.equipos.actual().some((x, i) => i !== omitir && DATOS.plegar(x) === DATOS.plegar(nombre)),
  async guardar(lista, mensaje) {
    try {
      await APP.db.guardarEquipos(APP.ajustesLiga, lista);
      await APP.refrescar();
      APP.aviso(mensaje);
    } catch (e) { APP.aviso(e.message); }
  },
};

APP.acciones.equipo_add = async () => {
  const v = await DIALOGO.formulario({
    titulo: 'Añadir equipo',
    mensaje: `Liga: <b>${APP.esc(APP.ajustesLiga)}</b>`,
    campos: [{ id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true }],
    aceptar: 'Añadir',
    validar: (x) => (APP.equipos.repetido(x.nombre, -1) ? { nombre: 'Ya está en la lista.' } : null),
  });
  if (v) await APP.equipos.guardar([...APP.equipos.actual(), v.nombre], 'Equipo añadido');
};

APP.acciones.equipo_ren = async (el) => {
  const i = Number(el.dataset.i);
  const lista = APP.equipos.actual();
  const v = await DIALOGO.formulario({
    titulo: 'Renombrar equipo',
    mensaje: 'Solo cambia el nombre en la lista. Las apuestas ya registradas no se modifican.',
    campos: [{ id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', valor: lista[i], requerido: true }],
    aceptar: 'Guardar',
    validar: (x) => (APP.equipos.repetido(x.nombre, i) ? { nombre: 'Ya está en la lista.' } : null),
  });
  if (v) await APP.equipos.guardar(lista.map((n, k) => (k === i ? v.nombre : n)), 'Nombre actualizado');
};

APP.acciones.equipo_del = async (el) => {
  const i = Number(el.dataset.i);
  const lista = APP.equipos.actual();
  const ok = await DIALOGO.confirmar({
    titulo: `¿Quitar «${lista[i]}»?`,
    mensaje: 'Se quita solo de la lista de esta liga. Las apuestas ya registradas no cambian, y si vuelves a escribirlo se guardará de nuevo.',
    aceptar: 'Quitar', peligro: true,
  });
  if (ok) await APP.equipos.guardar(lista.filter((_, k) => k !== i), 'Equipo quitado');
};

/** Renombrar un tipster: no toca las apuestas, junta las estadísticas del nombre antiguo y el nuevo (alias). */
APP.renombrarTipster = async (i) => {
  const lista = APP.catalogo.actual('tipsters');
  const viejo = lista[i];
  const v = await DIALOGO.formulario({
    titulo: 'Renombrar tipster',
    mensaje: `Las apuestas ya registradas <b>no se modifican</b>, pero las estadísticas de «${APP.esc(viejo)}» pasan a contarse con el nombre nuevo. Si escribes el nombre de otro tipster de la lista, <b>se unen</b>.`,
    campos: [{ id: 'nombre', etiqueta: 'Nombre nuevo', tipo: 'texto', valor: viejo, requerido: true }],
    aceptar: 'Guardar',
  });
  if (!v || DATOS.plegar(v.nombre) === DATOS.plegar(viejo) && v.nombre.trim() === viejo) return;
  const uniendo = lista.some((x, k) => k !== i && DATOS.plegar(x) === DATOS.plegar(v.nombre));
  try {
    await APP.db.renombrarTipster(viejo, v.nombre);
    await APP.refrescar();
    APP.aviso(uniendo ? 'Tipsters unidos' : 'Nombre actualizado');
  } catch (e) { APP.aviso(e.message); }
};
