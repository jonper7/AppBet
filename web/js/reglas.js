/* reglas.js — reglas de control del registro de picks (funciones puras).
   Cada regla devuelve mensajes claros. Un "error" bloquea el registro; un "aviso" solo informa.
   Las fechas son texto local "YYYY-MM-DDTHH:mm": el mes es slice(0,7) y el día slice(0,10). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calculos.js'));
  else root.REGLAS = factory(root.CALCULOS);
})(typeof self !== 'undefined' ? self : globalThis, function (C) {
  'use strict';

  const PARAMETROS_POR_DEFECTO = Object.freeze({
    banca_mensual: 100,
    stake_max_pct: 10,
    perdida_max_pct: 30,
    max_selecciones: 2,
    cuota_min: 2.0,
    max_apuestas_dia: 2,
    perdidas_seguidas_pausa: 2,
  });

  const MERCADOS_CON_LINEA = ['goles', 'córners', 'tiros']; // en estos mercados «Más de / Menos de» necesita un número
  const MERCADOS_CON_APLICA_A = ['goles', 'córners', 'tiros']; // totales que pueden ser del partido, del local o del visitante
  const LIMITE_BUILDER = 3; // mercados como máximo en un Bet Builder (varios mercados del mismo partido)
  const LIMITE_SELECCIONES = 10; // tope absoluto de selecciones en una apuesta, aunque se levante la regla
  const CUOTA_MINIMA_VALIDA = 1.01; // la cuota debe ser estrictamente mayor
  const UMBRAL_ALERTA = 0.75;

  const mesDe = (fecha) => String(fecha).slice(0, 7);
  const diaDe = (fecha) => String(fecha).slice(0, 10);
  const num2 = (n) => C.redondear2(n).toFixed(2).replace('.', ',');
  const dinero = num2;
  const pct = (n) => `${Math.round(n * 100)}%`;
  const normalizar = (t) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // palabras que delatan el mercado cuando alguien escribe un total en «otro»
  const PALABRAS_MERCADO = [[/gol/i, 'goles'], [/c[oó]rner/i, 'córners'], [/tiro|remate/i, 'tiros'], [/tarjeta/i, 'tarjetas']];

  function mesSiguiente(mes) {
    let [a, m] = mes.split('-').map(Number);
    m += 1;
    if (m > 12) { m = 1; a += 1; }
    return `${a}-${String(m).padStart(2, '0')}`;
  }

  /**
   * Entre las versiones de un mismo mes gana, siempre de la misma forma: la guardada por el usuario
   * sobre la creada por defecto, luego la más reciente (`creada_en`) y, por último, el id.
   */
  function elegirConfig(lista) {
    const prioridad = (c) => (c.origen === 'por_defecto' ? 0 : 1);
    return [...lista].sort((a, b) => prioridad(b) - prioridad(a)
      || String(b.creada_en || '').localeCompare(String(a.creada_en || ''))
      || String(b.id || '').localeCompare(String(a.id || '')))[0];
  }

  /** Qué versión rige en `mes`: { elegida, versiones (cuántas hay para ese mes), vigente_desde }. */
  function infoConfig(configs, mes) {
    const validas = (configs || []).filter((c) => c.vigente_desde <= mes);
    if (!validas.length) return { elegida: null, versiones: 0, vigente_desde: null };
    const ultimo = validas.reduce((m, c) => (c.vigente_desde > m ? c.vigente_desde : m), '');
    const delMes = validas.filter((c) => c.vigente_desde === ultimo);
    return { elegida: elegirConfig(delMes), versiones: delMes.length, vigente_desde: ultimo };
  }

  /** Parámetros que rigen en `mes`. */
  function configVigente(configs, mes) {
    return Object.assign({}, PARAMETROS_POR_DEFECTO, infoConfig(configs, mes).elegida || {});
  }

  const ETIQUETAS_CONFIG = {
    banca_mensual: 'Banca mensual', stake_max_pct: 'Stake máximo (%)', perdida_max_pct: 'Pérdida máxima mensual (%)',
    max_selecciones: 'Selecciones por combinada', cuota_min: 'Cuota total mínima', max_apuestas_dia: 'Apuestas por día',
    perdidas_seguidas_pausa: 'Pérdidas seguidas para pausa',
  };
  const LIMITES_QUE_AFLOJAN = ['stake_max_pct', 'perdida_max_pct', 'max_selecciones', 'max_apuestas_dia'];

  /** Qué cambia entre los parámetros actuales y los nuevos; `sube` marca los límites que se aflojan. */
  function cambiosConfig(actual, nueva) {
    return Object.keys(ETIQUETAS_CONFIG).map((clave) => ({
      clave, etiqueta: ETIQUETAS_CONFIG[clave], antes: Number(actual[clave]), despues: C.leerNumero(nueva[clave]),
    })).filter((x) => Number.isFinite(x.despues) && x.antes !== x.despues)
      .map((x) => Object.assign(x, { sube: LIMITES_QUE_AFLOJAN.includes(x.clave) && x.despues > x.antes }));
  }

  /** Sigue los alias de nombres (viejo → nuevo) hasta el nombre vigente. Tolera cadenas y evita ciclos. */
  function resolverAlias(nombre, alias) {
    let actual = String(nombre || '').trim();
    const mapa = alias || {};
    const vistos = new Set();
    for (let paso = 0; paso < 10; paso += 1) {
      const clave = normalizar(actual);
      if (!clave || vistos.has(clave)) break;
      vistos.add(clave);
      const k = Object.keys(mapa).find((x) => normalizar(x) === clave);
      if (!k || normalizar(mapa[k]) === clave) break;
      actual = String(mapa[k]).trim();
    }
    return actual;
  }

  /** «A vs B», «A - B» o «A – B» → { local, visitante }; null si no tiene ese formato. */
  function separarPartido(texto) {
    const partes = String(texto || '').split(/\s+(?:vs\.?|v|-|–|—)\s+/i).map((p) => p.trim().replace(/\s+/g, ' ')).filter(Boolean);
    return partes.length === 2 ? { local: partes[0], visitante: partes[1] } : null;
  }

  const ayerDe = (dia) => {
    const d = new Date(`${dia}T12:00:00`);
    d.setDate(d.getDate() - 1);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  /** Partidos de las apuestas de hoy y de ayer (únicos, los más recientes primero), para repetirlos con un toque. */
  function partidosRecientes(lista, ahora, max = 8) {
    const dias = [diaDe(ahora), ayerDe(diaDe(ahora))];
    const vistos = new Set();
    const salida = [];
    [...(lista || [])].filter((a) => dias.includes(diaDe(a.fecha_hora))).sort((a, b) => (a.fecha_hora < b.fecha_hora ? 1 : -1)).forEach((a) => {
      (a.selecciones || []).forEach((s) => {
        const clave = normalizar(s.partido);
        if (!clave || vistos.has(clave)) return;
        vistos.add(clave);
        const eq = s.equipo_local && s.equipo_visitante ? { local: s.equipo_local, visitante: s.equipo_visitante } : separarPartido(s.partido);
        salida.push({ partido: s.partido, liga: s.liga, fecha_partido: s.fecha_partido, equipo_local: eq ? eq.local : s.partido, equipo_visitante: eq ? eq.visitante : '' });
      });
    });
    return salida.slice(0, max);
  }

  /** Valida parámetros editables. Devuelve lista de mensajes (vacía si todo está bien). */
  function validarConfig(p) {
    const e = [];
    const num = (k) => C.leerNumero(p[k]);
    if (!(num('banca_mensual') > 0)) e.push('La banca mensual debe ser mayor que 0.');
    const s = num('stake_max_pct');
    if (!(s > 0 && s <= 100)) e.push('El stake máximo debe estar entre 0 y 100 %.');
    const l = num('perdida_max_pct');
    if (!(l > 0 && l <= 100)) e.push('La pérdida máxima mensual debe estar entre 0 y 100 %.');
    const m = num('max_selecciones');
    if (!(Number.isInteger(m) && m >= 1 && m <= LIMITE_SELECCIONES)) e.push(`Las selecciones por combinada deben ser un entero entre 1 y ${LIMITE_SELECCIONES}.`);
    if (!(num('cuota_min') >= CUOTA_MINIMA_VALIDA)) e.push(`La cuota total mínima debe ser al menos ${num2(CUOTA_MINIMA_VALIDA)}.`);
    if (!(Number.isInteger(num('max_apuestas_dia')) && num('max_apuestas_dia') >= 1)) e.push('Las apuestas por día deben ser un entero de 1 o más.');
    if (!(Number.isInteger(num('perdidas_seguidas_pausa')) && num('perdidas_seguidas_pausa') >= 1)) e.push('Las pérdidas seguidas para sugerir pausa deben ser un entero de 1 o más.');
    return e;
  }

  const overrideActivo = (overrides, regla, periodo) =>
    (overrides || []).some((o) => o.regla === regla && o.periodo === periodo);

  /** Magnitudes derivadas del mes y del día en curso. Base de todas las reglas y del panel. */
  function situacion(ctx) {
    const cfg = ctx.config;
    const apuestas = ctx.apuestas || [];
    const mes = mesDe(ctx.ahora);
    const dia = diaDe(ctx.ahora);
    const delMes = apuestas.filter((a) => a.mes === mes);
    const gananciaMes = C.gananciaNetaTotal(delMes);
    const perdidaMes = Math.max(0, C.redondear2(-gananciaMes));
    const limitePerdida = C.redondear2((cfg.banca_mensual * cfg.perdida_max_pct) / 100);
    const stakeMax = C.redondear2((cfg.banca_mensual * cfg.stake_max_pct) / 100);
    const apuestasHoy = apuestas.filter((a) => diaDe(a.fecha_hora) === dia).length;
    const racha = C.rachaActual(apuestas);
    const depositosMes = C.redondear2(
      (ctx.depositos || []).filter((d) => d.tipo === 'deposito' && mesDe(d.fecha) === mes)
        .reduce((s, d) => s + d.monto, 0)
    );
    const retirosMes = C.redondear2(
      (ctx.depositos || []).filter((d) => d.tipo === 'retiro' && mesDe(d.fecha) === mes)
        .reduce((s, d) => s + d.monto, 0)
    );
    const usoPerdida = limitePerdida > 0 ? perdidaMes / limitePerdida : 0;
    const topePerdida = perdidaMes >= limitePerdida - 1e-9 && limitePerdida > 0;
    const topeDia = apuestasHoy >= cfg.max_apuestas_dia;
    const perdidaLevantada = overrideActivo(ctx.overrides, 'perdida_mensual', mes);
    const diaLevantado = overrideActivo(ctx.overrides, 'max_apuestas_dia', dia);
    const seleccionesLevantado = overrideActivo(ctx.overrides, 'max_selecciones', dia);
    const enJuego = C.redondear2(apuestas.filter((a) => a.estado === 'pendiente').reduce((s, a) => s + a.stake, 0));
    const bloqueado = (topePerdida && !perdidaLevantada) || (topeDia && !diaLevantado);
    return {
      mes, dia, gananciaMes, perdidaMes, limitePerdida, usoPerdida, stakeMax, apuestasHoy,
      racha, depositosMes, retirosMes, topePerdida, topeDia, perdidaLevantada, diaLevantado, seleccionesLevantado, enJuego,
      bancaActual: C.redondear2(cfg.banca_mensual + gananciaMes + depositosMes - retirosMes), // los depósitos suman y los retiros restan
      bloqueado,
      stakeMaximoHoy: bloqueado ? 0 : stakeMax,
    };
  }

  /** Validación de campos obligatorios y rangos (no depende del historial). */
  function validarCampos(b) {
    const e = [];
    const err = (codigo, mensaje) => e.push({ codigo, mensaje, levantable: false });
    if (!String(b.casa || '').trim()) err('casa', 'Indica la casa de apuestas.');
    if (!(Number.isFinite(b.stake) && b.stake > 0)) err('stake', 'El stake debe ser mayor que 0.');
    if (!b.fuente) err('fuente', 'Indica la fuente del pick.');
    if (b.fuente === 'tipster' && !String(b.tipster || '').trim()) err('tipster', 'Indica qué tipster te dio el pick.');
    if (!b.estado_emocional) err('estado_emocional', 'Indica tu estado emocional.');
    if (!(b.confianza >= 1 && b.confianza <= 5)) err('confianza', 'La confianza va de 1 a 5.');
    (b.selecciones || []).forEach((s, i) => {
      const n = i + 1;
      if (s.equipo_local !== undefined || s.equipo_visitante !== undefined) {
        const local = String(s.equipo_local || '').trim();
        const visit = String(s.equipo_visitante || '').trim();
        if (!local) err('equipo_local', `Selección ${n}: indica el equipo local.`);
        if (!visit) err('equipo_visitante', `Selección ${n}: indica el equipo visitante.`);
        if (local && visit && normalizar(local) === normalizar(visit)) err('equipos_iguales', `Selección ${n}: el equipo local y el visitante no pueden ser el mismo.`);
      } else if (!String(s.partido || '').trim()) err('partido', `Selección ${n}: indica el partido.`);
      if (!String(s.liga || '').trim()) err('liga', `Selección ${n}: indica la liga.`);
      if (!s.fecha_partido) err('fecha_partido', `Selección ${n}: indica la fecha y la hora del partido.`);
      if (!s.mercado) err('mercado', `Selección ${n}: indica el mercado.`);
      if (!String(s.seleccion || '').trim()) err('seleccion', `Selección ${n}: indica qué eliges.`);
      if (MERCADOS_CON_LINEA.includes(s.mercado)) {
        const l = C.leerNumero(s.linea);
        if (!(Number.isFinite(l) && l > 0)) err('linea', `Selección ${n}: indica la línea del mercado «${s.mercado}» (por ejemplo 2.5).`);
      }
      if (b.tipo !== 'builder' && !(Number.isFinite(s.cuota) && s.cuota > CUOTA_MINIMA_VALIDA)) {
        err('cuota', `Selección ${n}: la cuota debe ser mayor que ${num2(CUOTA_MINIMA_VALIDA)}.`);
      }
      const p = C.leerNumero(s.prob_propia);
      if (s.prob_propia !== '' && s.prob_propia != null && !(p > 0 && p < 100)) {
        err('prob_propia', `Selección ${n}: la probabilidad propia debe estar entre 0 y 100 %.`);
      }
    });
    if (b.tipo === 'builder') {
      if (!(Number.isFinite(b.cuota_total) && b.cuota_total > CUOTA_MINIMA_VALIDA)) {
        err('cuota_total', `Indica la cuota total del Bet Builder (la da la casa) mayor que ${num2(CUOTA_MINIMA_VALIDA)}.`);
      }
      const partidos = (b.selecciones || []).map((s) => normalizar(s.partido)).filter(Boolean);
      if (new Set(partidos).size > 1) err('builder_partidos', 'Un Bet Builder es de un solo partido: todos los mercados deben ser del mismo.');
    }
    return e;
  }

  /**
   * Evalúa un borrador de apuesta contra todas las reglas.
   * borrador: { stake, casa, fuente, confianza, estado_emocional, recuperando_perdida,
   *             selecciones: [{ partido, liga, fecha_partido, mercado, seleccion, cuota, prob_propia }] }
   * ctx: { config, apuestas, depositos, overrides, ahora }
   */
  function evaluarApuesta(borrador, ctx) {
    const cfg = ctx.config;
    const sit = situacion(ctx);
    const selecciones = borrador.selecciones || [];
    const builder = borrador.tipo === 'builder';
    const errores = validarCampos(borrador);
    const avisos = [];
    const error = (codigo, mensaje, levantable = false) => errores.push({ codigo, mensaje, levantable });
    const aviso = (codigo, mensaje) => avisos.push({ codigo, mensaje });

    // 1. Bloqueo por pérdida mensual (se puede levantar con aviso).
    if (sit.topePerdida) {
      if (sit.perdidaLevantada) {
        aviso('bloqueo_levantado', `Bloqueo por pérdida mensual levantado manualmente. Llevas −${dinero(sit.perdidaMes)} de un límite de ${dinero(sit.limitePerdida)}.`);
      } else {
        error('perdida_mensual', `Bloqueado: la pérdida neta del mes (−${dinero(sit.perdidaMes)}) llegó al límite de ${dinero(sit.limitePerdida)} (${cfg.perdida_max_pct} % de la banca). No se registran apuestas hasta el mes siguiente.`, true);
      }
    } else if (sit.usoPerdida >= UMBRAL_ALERTA) {
      aviso('cerca_limite', `Has consumido el ${pct(sit.usoPerdida)} del límite de pérdida mensual (−${dinero(sit.perdidaMes)} de ${dinero(sit.limitePerdida)}).`);
    }

    // Máximo de apuestas por día (mismo mecanismo de bloqueo levantable).
    if (sit.topeDia) {
      if (sit.diaLevantado) {
        aviso('dia_levantado', `Límite diario levantado manualmente: ya hay ${sit.apuestasHoy} apuestas hoy (máximo ${cfg.max_apuestas_dia}).`);
      } else {
        error('max_apuestas_dia', `Máximo de ${cfg.max_apuestas_dia} apuestas por día alcanzado (hoy: ${sit.apuestasHoy}). Vuelve mañana.`, true);
      }
    }

    // 2. Stake mayor al máximo: rechazar.
    if (Number.isFinite(borrador.stake) && C.redondear2(borrador.stake) > sit.stakeMax) {
      error('stake_max', `Stake rechazado: ${dinero(borrador.stake)} supera el máximo de ${dinero(sit.stakeMax)} (${cfg.stake_max_pct} % de la banca de ${dinero(cfg.banca_mensual)}).`);
    }

    // 3. Aviso si subo el stake respecto a la apuesta anterior después de una pérdida.
    const previa = [...(ctx.apuestas || [])].sort((a, b) => (a.fecha_hora < b.fecha_hora ? 1 : -1))[0];
    if (previa && previa.estado === 'perdida' && Number.isFinite(borrador.stake) && borrador.stake > previa.stake) {
      aviso('subida_stake', `Subes el stake tras una pérdida: ${dinero(previa.stake)} → ${dinero(borrador.stake)}. Es un patrón típico de recuperar pérdidas.`);
    }

    // Si esta apuesta pierde, ¿se supera el límite mensual?
    if (!sit.topePerdida && Number.isFinite(borrador.stake) && sit.perdidaMes + borrador.stake > sit.limitePerdida + 1e-9) {
      aviso('supera_margen', `Si pierdes esta apuesta, la pérdida del mes llegaría a −${dinero(sit.perdidaMes + borrador.stake)} y superaría el límite de ${dinero(sit.limitePerdida)}.`);
    }

    // 4. Combinada: máximo de selecciones, partidos distintos, cuota total mínima.
    if (selecciones.length === 0) {
      error('selecciones', 'Agrega al menos una selección.');
    } else if (builder) {
      // Bet Builder: de 2 a 3 mercados de un mismo partido; la cuota total mínima se mide sobre la cuota que da la casa.
      if (selecciones.length < 2) error('builder_minimo', 'Un Bet Builder necesita al menos 2 mercados del mismo partido.');
      if (selecciones.length > LIMITE_BUILDER) error('limite_builder', `Un Bet Builder admite como máximo ${LIMITE_BUILDER} mercados (tienes ${selecciones.length}).`);
      if (Number.isFinite(borrador.cuota_total) && borrador.cuota_total < cfg.cuota_min) {
        error('cuota_min', `Bet Builder rechazado: la cuota total ${num2(borrador.cuota_total)} es menor que el mínimo de ${num2(cfg.cuota_min)}.`);
      }
    } else {
      if (selecciones.length > LIMITE_SELECCIONES) {
        error('limite_selecciones', `Una apuesta admite como máximo ${LIMITE_SELECCIONES} selecciones (tienes ${selecciones.length}).`);
      } else if (selecciones.length > cfg.max_selecciones) {
        // Más selecciones que tu regla: se bloquea, y se puede levantar con aviso solo para hoy.
        if (sit.seleccionesLevantado) {
          aviso('selecciones_levantado', `Límite de selecciones levantado hoy: llevas ${selecciones.length} (tu regla es ${cfg.max_selecciones}). Cada selección extra baja mucho la probabilidad de acertar.`);
        } else {
          error('max_selecciones', `Combinada rechazada: tu regla permite como máximo ${cfg.max_selecciones} selecciones (tienes ${selecciones.length}).`, true);
        }
      }
    }
    if (selecciones.length >= 2 && !builder) {
      const partidos = selecciones.map((s) => normalizar(s.partido)).filter(Boolean);
      if (new Set(partidos).size < partidos.length) {
        error('partidos_repetidos', 'Combinada rechazada: las selecciones deben ser de partidos distintos.');
      }
      const cuotas = selecciones.map((s) => s.cuota);
      if (cuotas.every(Number.isFinite)) {
        const total = C.cuotaCombinada(cuotas);
        if (total < cfg.cuota_min) {
          error('cuota_min', `Combinada rechazada: la cuota total ${num2(total)} es menor que el mínimo de ${num2(cfg.cuota_min)}.`);
        }
      }
    }

    // 5. Depósitos del mes por encima de la banca mensual.
    if (sit.depositosMes > cfg.banca_mensual) {
      aviso('depositos', `Los depósitos del mes (${dinero(sit.depositosMes)}) superan la banca mensual de ${dinero(cfg.banca_mensual)}.`);
    }

    // 6. Pausa sugerida tras pérdidas seguidas.
    if (sit.racha.tipo === 'perdida' && sit.racha.n >= cfg.perdidas_seguidas_pausa) {
      aviso('pausa', `Llevas ${sit.racha.n} pérdidas seguidas. Se sugiere una pausa antes de apostar de nuevo.`);
    }

    if (borrador.recuperando_perdida) {
      aviso('recuperando', 'Marcaste que intentas recuperar una pérdida. Revisa si el pick se sostiene por sí solo.');
    }

    // La fecha del partido coincide al minuto con la hora del registro: suele ser «puse la hora de ahora».
    selecciones.forEach((s, i) => {
      if ((!builder || i === 0) && s.fecha_partido && String(s.fecha_partido) === ctx.ahora) {
        aviso('fecha_igual_registro', `Selección ${i + 1}: la fecha y la hora del partido coinciden con la hora de este registro (${ctx.ahora.replace('T', ' ')}). ¿Es la hora real del partido?`);
      }
    });

    // La línea es igual a la cuota: probablemente se escribió la cuota en el campo de la línea.
    selecciones.forEach((s, i) => {
      const l = C.leerNumero(s.linea);
      if (String(s.linea || '').trim() !== '' && Number.isFinite(l) && Number.isFinite(s.cuota) && Math.abs(l - s.cuota) < 1e-9) {
        aviso('linea_igual_cuota', `Selección ${i + 1}: la línea (${l}) es igual a la cuota. ¿Pusiste la cuota en el campo de la línea?`);
      }
    });

    // Mercado «otro» con un texto que parece un total con línea y que un mercado guiado cubriría.
    selecciones.forEach((s, i) => {
      if (s.mercado !== 'otro') return;
      const texto = String(s.seleccion || '');
      if (!/\d+[.,]5/.test(texto)) return;
      const hallado = PALABRAS_MERCADO.find(([re, m]) => re.test(texto) && MERCADOS_CON_LINEA.includes(m));
      if (hallado) aviso('otro_con_linea', `Selección ${i + 1}: «${texto.trim()}» parece un total de ${hallado[1]} con línea. Usa el mercado «${hallado[1]}» para que cuente bien en los reportes.`);
    });

    // Exposición repetida: el partido ya está en otra apuesta de hoy o pendiente.
    const idsRelevantes = new Set((ctx.apuestas || []).filter((a) => diaDe(a.fecha_hora) === sit.dia || a.estado === 'pendiente').map((a) => a.id));
    const yaAvisados = new Set();
    selecciones.forEach((s) => {
      const clave = normalizar(s.partido);
      if (!clave || yaAvisados.has(clave)) return;
      yaAvisados.add(clave);
      const ids = new Set((ctx.selecciones || []).filter((x) => idsRelevantes.has(x.apuesta_id) && normalizar(x.partido) === clave).map((x) => x.apuesta_id));
      if (ids.size >= 1) {
        aviso('exposicion_repetida', `Ya tienes ${String(s.partido).trim()} en ${ids.size} ${ids.size === 1 ? 'apuesta' : 'apuestas'} de hoy o pendientes. Repetir el partido concentra el riesgo.`);
      }
    });

    // Registro tardío: el partido ya empezó cuando registras.
    const tarde = selecciones.find((s) => s.fecha_partido && String(s.fecha_partido) < ctx.ahora);
    if (tarde) {
      aviso('registro_tardio', `El partido "${tarde.partido || 'seleccionado'}" ya empezó o terminó. Registrar con el resultado a la vista invalida la auditoría.`);
    }

    return { ok: errores.length === 0, errores, avisos, situacion: sit };
  }

  /** Semáforo y detalle por regla para el panel. */
  function estadoReglas(ctx) {
    const cfg = ctx.config;
    const s = situacion(ctx);
    const items = [];
    const item = (id, titulo, nivel, detalle) => items.push({ id, titulo, nivel, detalle });

    item('perdida_mensual', 'Pérdida mensual',
      s.topePerdida ? (s.perdidaLevantada ? 'ambar' : 'rojo') : s.usoPerdida >= UMBRAL_ALERTA ? 'ambar' : 'verde',
      s.topePerdida
        ? (s.perdidaLevantada ? 'Límite alcanzado, bloqueo levantado manualmente.' : `Límite alcanzado: registro bloqueado hasta ${mesSiguiente(s.mes)}.`)
        : `${s.perdidaMes > 0 ? '−' : ''}${dinero(s.perdidaMes)} de ${dinero(s.limitePerdida)} (${pct(s.usoPerdida)})`);
    item('apuestas_dia', 'Apuestas de hoy',
      s.topeDia ? (s.diaLevantado ? 'ambar' : 'rojo') : 'verde',
      `${s.apuestasHoy} de ${cfg.max_apuestas_dia}`);
    item('stake_max', 'Stake máximo', 'verde', `${dinero(s.stakeMax)} por apuesta (${cfg.stake_max_pct} % de ${dinero(cfg.banca_mensual)})`);
    item('combinada', 'Combinada', s.seleccionesLevantado ? 'ambar' : 'verde',
      s.seleccionesLevantado
        ? `Límite de ${cfg.max_selecciones} selecciones levantado hoy (máx. ${LIMITE_SELECCIONES})`
        : `Hasta ${cfg.max_selecciones} ${cfg.max_selecciones === 1 ? 'selección' : 'selecciones'}, partidos distintos, cuota total ≥ ${num2(cfg.cuota_min)}`);
    const pausa = s.racha.tipo === 'perdida' && s.racha.n >= cfg.perdidas_seguidas_pausa;
    item('pausa', 'Racha', pausa ? 'ambar' : 'verde',
      pausa ? `${s.racha.n} pérdidas seguidas: pausa sugerida` : s.racha.n ? `${s.racha.n} ${s.racha.tipo === 'ganada' ? 'ganadas' : 'perdidas'} seguidas` : 'Sin racha');
    const dep = s.depositosMes > cfg.banca_mensual;
    item('depositos', 'Depósitos del mes', dep ? 'ambar' : 'verde', `${dinero(s.depositosMes)} de ${dinero(cfg.banca_mensual)}`);

    const orden = { verde: 0, ambar: 1, rojo: 2 };
    const nivel = items.reduce((peor, i) => (orden[i.nivel] > orden[peor] ? i.nivel : peor), 'verde');
    return { nivel, items, situacion: s };
  }

  return {
    PARAMETROS_POR_DEFECTO, LIMITE_BUILDER, LIMITE_SELECCIONES, MERCADOS_CON_LINEA, MERCADOS_CON_APLICA_A,
    normalizar, infoConfig, cambiosConfig, partidosRecientes, separarPartido, resolverAlias, CUOTA_MINIMA_VALIDA, mesDe, diaDe, mesSiguiente, configVigente,
    validarConfig, overrideActivo, situacion, validarCampos, evaluarApuesta, estadoReglas,
  };
});
