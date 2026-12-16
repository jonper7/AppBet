/* vista_analisis.js — reportes: indicadores, curva de saldo, desgloses y calibración. */
APP.analisis = { mes: 'todo', dimension: 'mercado', dimSel: 'mercado' };

APP.vistas.analisis = {
  DIMENSIONES: [['mercado', 'Mercado'], ['liga', 'Liga'], ['casa', 'Casa'], ['fuente', 'Fuente'], ['emocion', 'Emoción'], ['tipo', 'Tipo']],

  /** Banca de referencia: la del mes elegido o, en «Todo», la suma de la banca de cada mes con apuestas. */
  bancaBase(lista, mes) {
    const { datos } = APP.estado;
    if (mes !== 'todo') return REGLAS.configVigente(datos.config, mes).banca_mensual;
    const meses = [...new Set(lista.map((a) => a.mes))];
    return meses.reduce((s, m) => s + REGLAS.configVigente(datos.config, m).banca_mensual, 0);
  },

  pintar(el) {
    const { lista, sit, datos } = APP.estado;
    const est = APP.analisis;
    const meses = [...new Set([sit.mes, ...lista.map((a) => a.mes)])].sort().reverse();
    const filtradas = est.mes === 'todo' ? lista : lista.filter((a) => a.mes === est.mes);
    const base = this.bancaBase(filtradas, est.mes);
    const inicioCurva = est.mes === 'todo' ? 0 : base;
    const resueltas = filtradas.filter((a) => a.estado !== 'pendiente' && a.estado !== 'anulada');
    const yld = CALCULOS.yieldTotal(filtradas);
    const roi = base > 0 ? CALCULOS.gananciaNetaTotal(filtradas) / base : null;
    const ac = CALCULOS.tasaAcierto(filtradas);
    const dd = CALCULOS.drawdownMaximo(filtradas, inicioCurva);
    const ev = REPORTES.evPromedio(filtradas);
    const clv = REPORTES.clvPromedio(filtradas);
    const curva = REPORTES.curvaSaldo(filtradas, inicioCurva);
    const filas = REPORTES.desglose(filtradas, est.dimension);
    const maxNeto = Math.max(...filas.map((f) => Math.abs(f.neto)), 1);
    const cal = REPORTES.calibracion(lista);
    const DIM_SEL = [['mercado', 'Mercado'], ['mercado_aplica', 'Mercado y a quién'], ['liga', 'Liga']];
    const filasSel = REPORTES.aciertoPorSeleccion(filtradas, est.dimSel);
    const filaSel = (f) => `<div class="tabla__fila" style="--ini:0%;--w:${(f.acierto * 100).toFixed(0)}%;--col:var(--acento)">
      <span class="tabla__nom">${APP.esc(f.nombre)}${f.pequena ? '<small class="etiqueta-muestra">muestra pequeña</small>' : ''}</span>
      <span class="tabla__num suave">${f.ganadas}/${f.n}</span>
      <span class="tabla__num"><b>${APP.pct(f.acierto, 0)}</b></span>
      <span class="tabla__num suave">${f.esperado === null ? '—' : APP.pct(f.esperado, 0)}</span>
      <span class="tabla__num ${APP.clase(f.diferencia)}">${f.diferencia === null ? '—' : APP.pctSigno(f.diferencia, 0)}</span></div>`;
    const tipsters = REPORTES.estadisticaTipsters(filtradas, { alias: datos.ajustes.alias_tipsters || {}, catalogo: DATOS.catalogoDe(datos, 'tipsters') });
    const tarjetaTipster = (t) => `<div class="tarjeta tipster">
      <div class="tipster__cab"><div class="tarjeta__etq">${APP.esc(t.nombre)}${t.sinNombre ? ' (apuestas antiguas sin nombre)' : ''}</div>${t.pequena ? '<small class="etiqueta-muestra">muestra pequeña</small>' : ''}</div>
      <div class="tipster__cuerpo">
        <div><div class="tarjeta__cifra ${t.acierto !== null ? (t.acierto >= 0.5 ? 'pos' : 'neg') : ''}">${APP.pct(t.acierto, 0)}</div><div class="tarjeta__sub">${t.ganadas}G · ${t.perdidas}P${t.pendientes ? ` · ${t.pendientes} pend.` : ''}</div></div>
        <div class="tipster__datos">
          <span>Yield <b class="${APP.clase(t.yield)}">${APP.pctSigno(t.yield, 1)}</b></span>
          <span>Neto <b class="${APP.clase(t.neto)}">${APP.dineroSigno(t.neto)}</b></span>
          <span>Selecciones <b>${APP.pct(t.aciertoSelecciones, 0)}</b> <small>(${t.selecciones})</small></span>
          <span>Cuota media <b>${APP.cuota(t.cuotaMedia)}</b></span>
          <span>Racha <b>${t.racha.n ? `${t.racha.n} ${t.racha.tipo === 'ganada' ? 'G' : 'P'}` : '—'}</b></span>
          <span>Apuestas <b>${t.apuestas}</b></span>
        </div>
      </div>
    </div>`;

    const tarjeta = (etq, cifra, sub, cls = '') =>
      `<div class="tarjeta"><div class="tarjeta__etq">${etq}</div><div class="tarjeta__cifra ${cls}">${cifra}</div><div class="tarjeta__sub">${sub}</div></div>`;
    const filaHtml = (f) => {
      const ancho = (Math.abs(f.neto) / maxNeto) * 50;
      const positivo = f.neto >= 0;
      return `<div class="tabla__fila" style="--w:${ancho.toFixed(1)}%;--ini:${positivo ? 50 : 50 - ancho}%;--col:${positivo ? 'var(--verde)' : 'var(--rojo)'}">
        <span class="tabla__nom">${APP.esc(f.nombre)}${f.pequena ? '<small class="etiqueta-muestra">muestra pequeña</small>' : ''}</span><span class="tabla__num suave">${f.n}</span>
        <span class="tabla__num ${APP.clase(f.neto)}">${APP.dineroSigno(f.neto)}</span>
        <span class="tabla__num ${APP.clase(f.yield)}">${APP.pctSigno(f.yield, 0)}</span>
        <span class="tabla__num">${APP.pct(f.acierto, 0)}</span></div>`;
    };

    let bloqueCalibracion;
    if (!cal.suficiente) {
      bloqueCalibracion = `
        <div class="vacio vacio--lista"><b>muestra insuficiente (&lt;${cal.minimo})</b>Hacen falta ${cal.minimo} selecciones liquidadas con probabilidad propia para calibrar. Llevas ${cal.n}.</div>
        <div class="barra progreso-muestra"><div class="barra__relleno" style="--p:${Math.min(100, (cal.n / cal.minimo) * 100).toFixed(0)}%"></div></div>
        <div class="barra__leyenda"><span>${cal.n} de ${cal.minimo}</span><span>Escribe tu probabilidad al registrar</span></div>`;
    } else {
      const mejor = cal.brierMercado !== null && cal.brier < cal.brierMercado;
      bloqueCalibracion = `
        <div class="brier">
          <div class="tarjeta"><div class="tarjeta__etq">Brier (tú)</div><div class="tarjeta__cifra">${cal.brier.toFixed(3).replace('.', ',')}</div><div class="tarjeta__sub">Menor es mejor · ${cal.n} selecciones</div></div>
          <div class="tarjeta ${mejor ? 'tarjeta--verde' : 'tarjeta--rojo'}"><div class="tarjeta__etq">Brier (mercado)</div><div class="tarjeta__cifra">${cal.brierMercado === null ? '—' : cal.brierMercado.toFixed(3).replace('.', ',')}</div><div class="tarjeta__sub">${mejor ? 'Tu modelo mejora al mercado' : 'El mercado calibra mejor'}</div></div>
        </div>
        <div id="calib-grafica"></div>
        <div class="tabla" style="margin-top:10px">
          <div class="tabla__fila tabla__fila--cab"><span>Tramo</span><span class="tabla__num">n</span><span class="tabla__num">Prob.</span><span class="tabla__num">Real</span><span class="tabla__num">Dif.</span></div>
          ${cal.tramos.filter((t) => t.n).map((t) => `<div class="tabla__fila"><span class="tabla__nom">${t.desde}–${t.hasta} %</span><span class="tabla__num suave">${t.n}</span><span class="tabla__num">${APP.pct(t.probMedia, 0)}</span><span class="tabla__num">${APP.pct(t.frecuencia, 0)}</span><span class="tabla__num ${APP.clase(t.frecuencia - t.probMedia)}">${APP.pctSigno(t.frecuencia - t.probMedia, 0)}</span></div>`).join('')}
        </div>`;
    }

    el.innerHTML = `
      <header class="vista__cab"><div><div class="vista__sup">Reportes</div><h1 class="vista__titulo">Análisis</h1></div></header>
      <div class="pila">
        <div class="fichas">
          <button class="ficha ${est.mes === 'todo' ? 'on' : ''}" data-accion="analisis_mes" data-valor="todo">Todo</button>
          ${meses.map((m) => `<button class="ficha ${est.mes === m ? 'on' : ''}" data-accion="analisis_mes" data-valor="${m}">${APP.nombreMes(m, false)}</button>`).join('')}
        </div>

        ${resueltas.length ? '' : `<div class="mensajes">${APP.mensaje('info', 'Aún no hay apuestas liquidadas en este periodo. Liquida alguna para ver los indicadores.')}</div>`}

        <div class="rejilla">
          ${tarjeta('Yield', APP.pctSigno(yld), `${resueltas.length} apuestas resueltas`, APP.clase(yld))}
          ${tarjeta('ROI s/ banca', APP.pctSigno(roi), `Base ${APP.dinero(base)}`, APP.clase(roi))}
          ${tarjeta('Acierto', APP.pct(ac, 0), 'Ganadas / (ganadas + perdidas)')}
          ${tarjeta('Drawdown máx.', APP.dinero(dd), 'Mayor caída desde un pico')}
          ${tarjeta('EV medio', APP.pctSigno(ev.valor), ev.n ? `Esperado ${APP.dineroSigno(ev.esperada)} · real ${APP.dineroSigno(ev.real)}` : 'Escribe tu probabilidad al apostar', APP.clase(ev.valor))}
          ${tarjeta('CLV medio', APP.pctSigno(clv.valor), clv.n ? `${clv.n} selecciones con cuota de cierre` : 'Anota la cuota de cierre en el detalle', APP.clase(clv.valor))}
        </div>

        <section class="bloque">
          <div class="bloque__cab"><div><div class="bloque__tit">${est.mes === 'todo' ? 'Ganancia acumulada' : 'Curva de saldo'}</div><div class="bloque__sub">${est.mes === 'todo' ? 'Suma de todos los meses, desde 0' : `Desde la banca inicial de ${APP.dinero(base)}`}</div></div></div>
          <div id="curva-saldo"></div>
        </section>

        <section class="bloque">
          <div class="bloque__cab"><div><div class="bloque__tit">Desgloses</div><div class="bloque__sub">Solo apuestas resueltas. Una combinada cuenta en cada mercado y liga de sus selecciones.</div></div></div>
          <div class="fichas" style="margin-bottom:6px">
            ${this.DIMENSIONES.map(([k, t]) => `<button class="ficha ${est.dimension === k ? 'on' : ''}" data-accion="analisis_dim" data-valor="${k}">${t}</button>`).join('')}
          </div>
          <div class="tabla">
            <div class="tabla__fila tabla__fila--cab"><span>${this.DIMENSIONES.find(([k]) => k === est.dimension)[1]}</span><span class="tabla__num">n</span><span class="tabla__num">Neto</span><span class="tabla__num">Yield</span><span class="tabla__num">Acierto</span></div>
            ${filas.length ? filas.map(filaHtml).join('') : '<div class="vacio vacio--lista">Sin datos en este periodo.</div>'}
          </div>
        </section>

        <section class="bloque">
          <div class="bloque__cab"><div><div class="bloque__tit">Acierto por selección</div><div class="bloque__sub">Cada selección cuenta aparte, también las de un Bet Builder o una combinada: así ves en qué mercados aciertas más. «Esperado» es lo que implican las cuotas (solo patas con cuota propia).</div></div></div>
          <div class="fichas" style="margin-bottom:6px">
            ${DIM_SEL.map(([k, t]) => `<button class="ficha ${est.dimSel === k ? 'on' : ''}" data-accion="analisis_dim_sel" data-valor="${k}">${t}</button>`).join('')}
          </div>
          <div class="tabla">
            <div class="tabla__fila tabla__fila--cab"><span>${DIM_SEL.find(([k]) => k === est.dimSel)[1]}</span><span class="tabla__num">G/n</span><span class="tabla__num">Acierto</span><span class="tabla__num">Esper.</span><span class="tabla__num">Dif.</span></div>
            ${filasSel.length ? filasSel.map(filaSel).join('') : '<div class="vacio vacio--lista">Aún no hay selecciones liquidadas con resultado en este periodo. En los Bet Builder y las combinadas perdidas, marca el resultado de cada mercado al liquidar.</div>'}
          </div>
        </section>

        <section class="bloque">
          <div class="bloque__cab"><div><div class="bloque__tit">Tipsters</div><div class="bloque__sub">Acierto de cada tipster en este periodo: ganadas / (ganadas + perdidas). «Selecciones» cuenta cada pata liquidada.</div></div></div>
          <div class="lista">${tipsters.length ? tipsters.map(tarjetaTipster).join('') : '<div class="vacio vacio--lista">Aún no hay apuestas con fuente «tipster» en este periodo. Al registrar, elige esa fuente y escribe su nombre.</div>'}</div>
          <p class="bloque__sub" style="margin-top:12px">Los nombres se editan en Ajustes → Tipsters: al renombrar, las estadísticas juntan el nombre antiguo y el nuevo.</p>
        </section>

        <section class="bloque">
          <div class="bloque__cab"><div><div class="bloque__tit">Calibración</div><div class="bloque__sub">Con todo el historial: ¿tus probabilidades se cumplen?</div></div></div>
          ${bloqueCalibracion}
        </section>
      </div>`;

    GRAFICAS.linea(el.querySelector('#curva-saldo'), curva, { referencia: inicioCurva, formato: (n) => APP.dinero(n) });
    if (cal.suficiente) GRAFICAS.calibracion(el.querySelector('#calib-grafica'), cal.tramos);
  },
};

APP.acciones.analisis_mes = (el) => { APP.analisis.mes = el.dataset.valor; APP.pintar(); };
APP.acciones.analisis_dim = (el) => { APP.analisis.dimension = el.dataset.valor; APP.pintar(); };
APP.acciones.analisis_dim_sel = (el) => { APP.analisis.dimSel = el.dataset.valor; APP.pintar(); };
