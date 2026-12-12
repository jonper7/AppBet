const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../web/js/reglas.js');
const RP = require('../web/js/reportes.js');
const D = require('../web/js/datos.js');
const E = require('../web/js/exportar.js');

const AHORA = '2026-11-15T20:00';
const cfg = R.PARAMETROS_POR_DEFECTO;
const sel = (partido, cuota, extra = {}) => Object.assign({
  partido, liga: 'Liga', fecha_partido: '2026-11-16T20:00', mercado: '1X2', seleccion: 'Local', cuota, prob_propia: '',
}, extra);
const borrador = (stake, selecciones) => ({
  casa: 'Casa', stake, fuente: 'análisis propio', confianza: 3, estado_emocional: 'tranquilo', recuperando_perdida: false, selecciones,
});
const ctx = (extra = {}) => Object.assign({ config: cfg, apuestas: [], selecciones: [], depositos: [], overrides: [], ahora: AHORA }, extra);
const codigos = (l) => l.map((x) => x.codigo);

// ---------- C1: fecha del partido ----------

test('C1: sin fecha y hora del partido no se puede guardar', () => {
  const r = R.evaluarApuesta(borrador(5, [sel('A vs B', 1.8, { fecha_partido: '' })]), ctx());
  assert.ok(codigos(r.errores).includes('fecha_partido'));
  assert.match(r.errores.find((e) => e.codigo === 'fecha_partido').mensaje, /fecha y la hora/);
});

test('C1: aviso suave si la fecha del partido coincide al minuto con la hora del registro', () => {
  const igual = R.evaluarApuesta(borrador(5, [sel('A vs B', 1.8, { fecha_partido: AHORA })]), ctx());
  assert.ok(codigos(igual.avisos).includes('fecha_igual_registro'));
  assert.equal(igual.ok, true);
  const distinta = R.evaluarApuesta(borrador(5, [sel('A vs B', 1.8, { fecha_partido: '2026-11-15T20:01' })]), ctx());
  assert.ok(!codigos(distinta.avisos).includes('fecha_igual_registro'));
});

// ---------- C2: repetir partido ----------

test('C2: partidos recientes = los de hoy y ayer, sin duplicados (ignora tildes y mayúsculas), lo más reciente primero', () => {
  const ap = (id, fecha, sels) => ({ id, fecha_hora: fecha, selecciones: sels.map((p) => ({ partido: p, liga: 'UNL', fecha_partido: '2026-11-15T14:45' })) });
  const lista = [
    ap('1', '2026-11-15T10:00', ['Bélgica vs Italia', 'Turquía vs Georgia']),
    ap('2', '2026-11-15T12:00', ['belgica vs italia', 'Francia vs Ucrania']),
    ap('3', '2026-11-14T12:00', ['Polonia vs Escocia']),
    ap('4', '2026-11-13T12:00', ['Antiguo vs Viejo']),
  ];
  const r = R.partidosRecientes(lista, AHORA);
  assert.deepEqual(r.map((x) => x.partido), ['belgica vs italia', 'Francia vs Ucrania', 'Turquía vs Georgia', 'Polonia vs Escocia']);
  assert.equal(r[0].liga, 'UNL');
  assert.deepEqual(R.partidosRecientes([], AHORA), []);
  assert.deepEqual(R.partidosRecientes([ap('4', '2026-11-13T12:00', ['X vs Y'])], AHORA), []);
});

test('C2: el ayer cruza bien el cambio de mes', () => {
  const lista = [{ id: '1', fecha_hora: '2026-10-31T22:00', selecciones: [{ partido: 'A vs B', liga: 'L', fecha_partido: '' }] }];
  assert.equal(R.partidosRecientes(lista, '2026-11-01T09:00').length, 1);
});

// ---------- C3: a quién aplica ----------

test('C3: los mercados de totales guardan «a quién aplica» (por defecto total); el resto no', async () => {
  const db = D.crear(D.adaptadorMemoria());
  await db.asegurarConfig(AHORA);
  const goles = (extra) => sel('A', 1.9, Object.assign({ mercado: 'goles', seleccion: 'Más de', linea: '2.5' }, extra));
  const r1 = await db.registrarApuesta(borrador(5, [goles({ aplica_a: 'local' })]), AHORA);
  assert.equal(r1.selecciones[0].aplica_a, 'local');
  const r2 = await db.registrarApuesta(borrador(5, [goles({})]), '2026-11-15T21:00');
  assert.equal(r2.selecciones[0].aplica_a, 'total');
  const r3 = await db.registrarApuesta(borrador(5, [goles({ aplica_a: 'cualquiera' })]), '2026-11-16T09:00');
  assert.equal(r3.selecciones[0].aplica_a, 'total');
  const r4 = await db.registrarApuesta(borrador(5, [sel('B', 1.9, { aplica_a: 'local' })]), '2026-11-17T09:00');
  assert.equal('aplica_a' in r4.selecciones[0], false);
});

test('C3: el CSV lleva la columna aplica_a de cada selección', () => {
  const csv = E.csvApuestas([{ id: 'a', selecciones: [{ partido: 'A', mercado: 'córners', aplica_a: 'visitante' }] }]);
  const [cab, fila] = csv.split('\r\n');
  assert.ok(cab.includes('aplica_a_1'));
  assert.ok(fila.includes('visitante'));
});

// ---------- C4: validaciones nuevas ----------

test('C4.1: aviso si la línea es igual a la cuota', () => {
  const r = R.evaluarApuesta(borrador(5, [sel('A vs B', 1.34, { mercado: 'goles', seleccion: 'Más de', linea: '1.34' })]), ctx());
  assert.ok(codigos(r.avisos).includes('linea_igual_cuota'));
  assert.equal(r.ok, true);
  const bien = R.evaluarApuesta(borrador(5, [sel('A vs B', 1.34, { mercado: 'goles', seleccion: 'Más de', linea: '2.5' })]), ctx());
  assert.ok(!codigos(bien.avisos).includes('linea_igual_cuota'));
});

test('C4.2: aviso si «otro» parece un total con línea que un mercado guiado cubriría', () => {
  const otro = (texto) => R.evaluarApuesta(borrador(5, [sel('A vs B', 1.8, { mercado: 'otro', seleccion: texto })]), ctx());
  assert.ok(codigos(otro('Bélgica más de 14.5 remates').avisos).includes('otro_con_linea'));
  assert.match(otro('Georgia más de 3,5 córners').avisos.find((a) => a.codigo === 'otro_con_linea').mensaje, /córners/);
  assert.ok(codigos(otro('Más de 2.5 goles').avisos).includes('otro_con_linea'));
  assert.ok(!codigos(otro('Haaland marca').avisos).includes('otro_con_linea'));
  assert.ok(!codigos(otro('Gana el local').avisos).includes('otro_con_linea'));
  assert.ok(!codigos(otro('Más de 14.5 faltas').avisos).includes('otro_con_linea'), 'sin mercado guiado que lo cubra');
  assert.equal(otro('Bélgica más de 14.5 remates').ok, true);
});

test('C4.3: exposición repetida: el partido ya está en apuestas de hoy o pendientes', () => {
  const apuestas = [
    { id: 'h1', fecha_hora: '2026-11-15T09:00', estado: 'perdida', stake: 5, mes: '2026-11' },
    { id: 'h2', fecha_hora: '2026-11-15T11:00', estado: 'pendiente', stake: 5, mes: '2026-11' },
    { id: 'v1', fecha_hora: '2026-11-10T11:00', estado: 'ganada', stake: 5, mes: '2026-11' },
    { id: 'p1', fecha_hora: '2026-11-12T11:00', estado: 'pendiente', stake: 5, mes: '2026-11' },
  ];
  const selecciones = [
    { id: 's1', apuesta_id: 'h1', partido: 'República Checa vs España' },
    { id: 's2', apuesta_id: 'h2', partido: 'república checa vs españa' },
    { id: 's3', apuesta_id: 'v1', partido: 'Italia vs Francia' }, // vieja y liquidada: no cuenta
    { id: 's4', apuesta_id: 'p1', partido: 'Bélgica vs Italia' }, // pendiente de otro día: cuenta
  ];
  const holgada = Object.assign({}, cfg, { max_apuestas_dia: 10 }); // para que el límite diario no interfiera
  const evalua = (partido) => R.evaluarApuesta(borrador(5, [sel(partido, 1.8)]), ctx({ apuestas, selecciones, config: holgada }));
  const rep = evalua('República Checa vs España');
  assert.ok(codigos(rep.avisos).includes('exposicion_repetida'));
  assert.match(rep.avisos.find((a) => a.codigo === 'exposicion_repetida').mensaje, /en 2 apuestas/);
  assert.equal(rep.ok, true, 'es un aviso: no impide guardar');
  assert.ok(codigos(evalua('Bélgica vs Italia').avisos).includes('exposicion_repetida'));
  assert.ok(!codigos(evalua('Italia vs Francia').avisos).includes('exposicion_repetida'));
  assert.ok(!codigos(evalua('Otro vs Distinto').avisos).includes('exposicion_repetida'));
});

test('C4.3: el registro real lleva las selecciones en el contexto', async () => {
  const db = D.crear(D.adaptadorMemoria());
  await db.asegurarConfig(AHORA);
  await db.registrarApuesta(borrador(5, [sel('Italia vs Francia', 1.8)]), '2026-11-15T10:00');
  const datos = await db.cargar();
  const c = db.contexto(datos, AHORA);
  assert.equal(c.selecciones.length, 1);
  const r = R.evaluarApuesta(borrador(5, [sel('italia vs francia', 1.8)]), c);
  assert.ok(codigos(r.avisos).includes('exposicion_repetida'));
});

test('partidos distintos: ahora también ignora tildes', () => {
  const r = R.evaluarApuesta(borrador(5, [sel('Bélgica vs Italia', 1.5), sel('belgica vs italia', 1.6)]), ctx());
  assert.ok(codigos(r.errores).includes('partidos_repetidos'));
});

// ---------- C6: costo de bloqueos ----------

test('C6: costo de los bloqueos levantados en el mes (a partir del registro de cambios)', () => {
  const log = [
    { tipo: 'bloqueo_levantado', regla: 'max_apuestas_dia', periodo: '2026-11-12', fecha_hora: '2026-11-12T10:00' },
    { tipo: 'bloqueo_levantado', regla: 'max_selecciones', periodo: '2026-11-12', fecha_hora: '2026-11-12T10:30' },
    { tipo: 'bloqueo_levantado', regla: 'perdida_mensual', periodo: '2026-11', fecha_hora: '2026-11-14T09:00' },
    { tipo: 'bloqueo_levantado', regla: 'max_apuestas_dia', periodo: '2026-10-30', fecha_hora: '2026-10-30T10:00' }, // otro mes
    { tipo: 'liquidacion', fecha_hora: '2026-11-12T12:00' },
  ];
  const ap = (id, fecha, stake, neto) => ({ id, fecha_hora: fecha, mes: fecha.slice(0, 7), stake, ganancia_neta: neto, estado: neto === null ? 'pendiente' : 'perdida' });
  const apuestas = [
    ap('a', '2026-11-12T09:00', 10, -10), // antes del bloqueo: no cuenta
    ap('b', '2026-11-12T11:00', 12, -12), // día cubierto, después del bloqueo
    ap('c', '2026-11-13T11:00', 5, -5),   // otro día y antes del bloqueo mensual
    ap('d', '2026-11-14T10:00', 8, 4),    // después del bloqueo mensual
    ap('e', '2026-11-15T10:00', 6, null), // idem, pendiente
  ];
  const r = RP.costoBloqueos(log, apuestas, '2026-11');
  assert.equal(r.n, 3);
  assert.equal(r.apuestas, 3);
  assert.equal(r.apostado, 26);
  assert.equal(r.neto, -8);
  assert.deepEqual(RP.costoBloqueos(log, apuestas, '2026-09'), { n: 0, apuestas: 0, apostado: 0, neto: 0 });
});

// ---------- C7: una versión de parámetros por mes ----------

test('C7: con dos versiones del mismo mes gana siempre la misma (usuario > por defecto > más reciente > id)', () => {
  const uno = { id: 'a', vigente_desde: '2026-11', creada_en: '2026-11-01T10:00', stake_max_pct: 20 };
  const dos = { id: 'b', vigente_desde: '2026-11', creada_en: '2026-11-05T10:00', stake_max_pct: 10 };
  assert.equal(R.configVigente([uno, dos], '2026-11').stake_max_pct, 10); // más reciente
  assert.equal(R.configVigente([dos, uno], '2026-11').stake_max_pct, 10); // sin depender del orden
  const porDefecto = { id: 'c', vigente_desde: '2026-11', creada_en: '2026-11-09T10:00', origen: 'por_defecto', stake_max_pct: 10 };
  const usuario = { id: 'd', vigente_desde: '2026-11', creada_en: '2026-11-02T10:00', origen: 'usuario', stake_max_pct: 25 };
  assert.equal(R.configVigente([porDefecto, usuario], '2026-11').stake_max_pct, 25);
  assert.equal(R.configVigente([usuario, porDefecto], '2026-11').stake_max_pct, 25);
  const mismaHoraA = { id: 'a1', vigente_desde: '2026-11', creada_en: 'x', stake_max_pct: 1 };
  const mismaHoraB = { id: 'b1', vigente_desde: '2026-11', creada_en: 'x', stake_max_pct: 2 };
  assert.equal(R.configVigente([mismaHoraA, mismaHoraB], '2026-11').stake_max_pct, 2);
  assert.equal(R.configVigente([mismaHoraB, mismaHoraA], '2026-11').stake_max_pct, 2);
});

test('C7: infoConfig cuenta las versiones del mes y la de un mes anterior sigue rigiendo', () => {
  const configs = [
    { id: 'a', vigente_desde: '2026-10', creada_en: '1', stake_max_pct: 5 },
    { id: 'b', vigente_desde: '2026-11', creada_en: '1', stake_max_pct: 6 },
    { id: 'c', vigente_desde: '2026-11', creada_en: '2', stake_max_pct: 7 },
  ];
  const nov = R.infoConfig(configs, '2026-11');
  assert.equal(nov.versiones, 2);
  assert.equal(nov.elegida.id, 'c');
  const dic = R.infoConfig(configs, '2026-12');
  assert.equal(dic.vigente_desde, '2026-11');
  assert.equal(R.infoConfig(configs, '2026-10').versiones, 1);
  assert.deepEqual(R.infoConfig([], '2026-10'), { elegida: null, versiones: 0, vigente_desde: null });
});

test('C7: guardar parámetros dos veces para el mismo mes no crea versiones nuevas', async () => {
  const db = D.crear(D.adaptadorMemoria());
  await db.asegurarConfig(AHORA);
  const params = { banca_mensual: 100, stake_max_pct: 10, perdida_max_pct: 30, max_selecciones: 2, cuota_min: 2, max_apuestas_dia: 2, perdidas_seguidas_pausa: 2 };
  const a = await db.guardarConfig(Object.assign({}, params, { stake_max_pct: 15 }), AHORA);
  const b = await db.guardarConfig(Object.assign({}, params, { stake_max_pct: 20 }), '2026-11-16T10:00');
  assert.equal(a.id, b.id);
  assert.equal(a.origen, 'usuario');
  const datos = await db.cargar();
  assert.equal(datos.config.filter((c) => c.vigente_desde === '2026-12').length, 1);
  assert.equal(R.configVigente(datos.config, '2026-12').stake_max_pct, 20);
  assert.ok(datos.log.filter((l) => l.tipo === 'config').length >= 2, 'queda antes y después en el registro');
});

test('C7: la configuración creada sola se marca «por defecto» y no tapa la del usuario al importar', async () => {
  const origen = D.crear(D.adaptadorMemoria());
  await origen.asegurarConfig('2026-10-20T10:00');
  await origen.guardarConfig({ banca_mensual: 100, stake_max_pct: 20, perdida_max_pct: 70, max_selecciones: 2, cuota_min: 2, max_apuestas_dia: 2, perdidas_seguidas_pausa: 2 }, '2026-10-25T10:00');
  const copia = JSON.parse(JSON.stringify(await origen.exportarCopia('2026-11-01T10:00')));

  const nuevo = D.crear(D.adaptadorMemoria());
  await nuevo.asegurarConfig('2026-11-18T10:00'); // dispositivo nuevo: crea el 2026-11 por defecto
  assert.equal((await nuevo.cargar()).config[0].origen, 'por_defecto');
  await nuevo.importarCopia(copia);
  await nuevo.importarCopia(copia);
  const datos = await nuevo.cargar();
  const delMes = datos.config.filter((c) => c.vigente_desde === '2026-11');
  assert.equal(delMes.length, 2, 'por defecto + la del usuario');
  assert.equal(R.configVigente(datos.config, '2026-11').stake_max_pct, 20, 'rige la del usuario');
});

test('C7: importar no añade una segunda versión del usuario para un mes que ya tiene una', async () => {
  const db = D.crear(D.adaptadorMemoria());
  await db.asegurarConfig('2026-10-20T10:00');
  await db.guardarConfig({ banca_mensual: 100, stake_max_pct: 12, perdida_max_pct: 30, max_selecciones: 2, cuota_min: 2, max_apuestas_dia: 2, perdidas_seguidas_pausa: 2 }, '2026-10-25T10:00');
  const otra = { aplicacion: 'registro-de-picks', version: 2, config: [{ id: 'otra', vigente_desde: '2026-11', creada_en: '2026-10-26T10:00', origen: 'usuario', stake_max_pct: 99 }] };
  await db.importarCopia(otra);
  const datos = await db.cargar();
  assert.equal(datos.config.filter((c) => c.vigente_desde === '2026-11').length, 1);
  assert.equal(R.configVigente(datos.config, '2026-11').stake_max_pct, 12);
});

test('C7: cambiosConfig lista lo que cambia y marca los límites que se aflojan', () => {
  const actual = { banca_mensual: 100, stake_max_pct: 10, perdida_max_pct: 30, max_selecciones: 2, cuota_min: 2, max_apuestas_dia: 2, perdidas_seguidas_pausa: 2 };
  const nueva = { banca_mensual: '100', stake_max_pct: '20', perdida_max_pct: '25', max_selecciones: '4', cuota_min: '2,00', max_apuestas_dia: '2', perdidas_seguidas_pausa: '2' };
  const c = R.cambiosConfig(actual, nueva);
  assert.deepEqual(c.map((x) => x.clave), ['stake_max_pct', 'perdida_max_pct', 'max_selecciones']);
  assert.equal(c.find((x) => x.clave === 'stake_max_pct').sube, true);
  assert.equal(c.find((x) => x.clave === 'perdida_max_pct').sube, false, 'bajar el límite no es aflojarlo');
  assert.equal(c.find((x) => x.clave === 'max_selecciones').despues, 4);
  assert.deepEqual(R.cambiosConfig(actual, actual), []);
});

// ---------- C9b: muestra pequeña ----------

test('C9b: las filas de los desgloses con menos de 30 apuestas se marcan como muestra pequeña', () => {
  const mk = (n, casa) => Array.from({ length: n }, (_, i) => ({
    id: `${casa}${i}`, estado: 'ganada', stake: 10, ganancia_neta: 5, fecha_hora: '2026-11-01T10:00', mes: '2026-11', casa, tipo: 'simple',
    fuente: 'x', estado_emocional: 'y', selecciones: [{ mercado: '1X2', liga: 'L' }],
  }));
  const filas = RP.desglose([...mk(29, 'Chica'), ...mk(30, 'Grande')], 'casa');
  assert.equal(filas.find((f) => f.nombre === 'Chica').pequena, true);
  assert.equal(filas.find((f) => f.nombre === 'Grande').pequena, false);
  assert.equal(RP.MUESTRA_PEQUENA, 30);
});
