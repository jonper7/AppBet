const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../web/js/datos.js');
const R = require('../web/js/reglas.js');
const C = require('../web/js/calculos.js');
const RP = require('../web/js/reportes.js');

const AHORA = '2026-12-13T20:00';
const leg = (mercado, seleccion, extra = {}) => Object.assign({
  partido: 'PSG vs Mamelodi Sundowns', equipo_local: 'PSG', equipo_visitante: 'Mamelodi Sundowns', liga: 'Mundial de Clubes',
  fecha_partido: '2026-12-14T20:00', mercado, seleccion, cuota: null, prob_propia: '',
}, extra);
// el boleto de Betano: ambos anotan = No + córners del PSG más de 5.5, cuota 2.22, stake 15
const boleto = (extra = {}) => Object.assign({
  tipo: 'builder', cuota_total: 2.22, casa: 'Betano', stake: 10, fuente: 'Claude', confianza: 3, estado_emocional: 'tranquilo', recuperando_perdida: false,
  selecciones: [
    leg('ambos anotan (BTTS)', 'No'),
    leg('córners', 'Más', { linea: '5.5', aplica_a: 'local' }),
  ],
}, extra);

async function nueva() {
  const db = D.crear(D.adaptadorMemoria());
  await db.asegurarConfig(AHORA);
  await db.registrarDeposito({ monto: '200', tipo: 'deposito', metodo: 'tarjeta', motivo: 'inicio' }, '2026-12-01T09:00');
  return db;
}
const codigos = (b) => R.validarCampos(b).map((e) => e.codigo);

test('el boleto Bet Builder se registra con una sola cuota total y sin cuota por mercado', async () => {
  const db = await nueva();
  const { apuesta, selecciones } = await db.registrarApuesta(boleto(), '2026-12-13T10:00');
  assert.equal(apuesta.tipo, 'builder');
  assert.equal(apuesta.cuota_total, 2.22);
  assert.equal(selecciones.length, 2);
  assert.ok(selecciones.every((s) => s.cuota === null));
  assert.equal(selecciones[1].aplica_a, 'local');
});

test('un Bet Builder exige cuota total, 2 o 3 mercados y un solo partido', () => {
  assert.ok(codigos(boleto({ cuota_total: NaN })).includes('cuota_total'));
  assert.deepEqual(codigos(boleto()), []);
  const otro = boleto();
  otro.selecciones[1] = leg('córners', 'Más', { linea: '5.5', aplica_a: 'local', partido: 'Real vs Barça', equipo_local: 'Real', equipo_visitante: 'Barça' });
  assert.ok(codigos(otro).includes('builder_partidos'));
  const ctx = { ahora: AHORA, config: R.PARAMETROS_POR_DEFECTO, apuestas: [], depositos: [], overrides: [], selecciones: [] };
  const uno = R.evaluarApuesta(boleto({ selecciones: [leg('ambos anotan (BTTS)', 'No')] }), ctx);
  assert.ok(uno.errores.some((e) => e.codigo === 'builder_minimo'));
});

test('los mercados del mismo partido no disparan «partidos repetidos»; el máximo del builder es 3', async () => {
  const db = await nueva();
  const ctx = db.contexto(await db.cargar(), AHORA);
  const cuatro = boleto({ selecciones: [leg('ambos anotan (BTTS)', 'No'), leg('córners', 'Más', { linea: '5.5', aplica_a: 'local' }), leg('goles', 'Más', { linea: '1.5', aplica_a: 'total' }), leg('tiros', 'Más', { linea: '8.5', aplica_a: 'total' })] });
  const ev = R.evaluarApuesta(cuatro, ctx);
  assert.ok(ev.errores.some((e) => e.codigo === 'limite_builder'));
  assert.ok(!ev.errores.some((e) => e.codigo === 'partidos_repetidos'));
  const bien = R.evaluarApuesta(boleto(), ctx);
  assert.ok(!bien.errores.some((e) => e.codigo === 'partidos_repetidos'));
});

test('la cuota mínima se mide sobre la cuota total tecleada', async () => {
  const db = await nueva();
  const ctx = db.contexto(await db.cargar(), AHORA);
  const ev = R.evaluarApuesta(boleto({ cuota_total: 1.8 }), ctx);
  assert.ok(ev.errores.some((e) => e.codigo === 'cuota_min'));
});

test('liquidación: ganada cobra stake × cuota total; una pata perdida pierde todo; una anulada devuelve el stake', () => {
  const g = C.liquidacionDesdeSelecciones(15, [{ resultado: 'ganada' }, { resultado: 'ganada' }], 2.22);
  assert.deepEqual(g, { estado: 'ganada', retorno: 33.3 });
  assert.deepEqual(C.liquidacionDesdeSelecciones(15, [{ resultado: 'ganada' }, { resultado: 'perdida' }], 2.22), { estado: 'perdida', retorno: 0 });
  assert.deepEqual(C.liquidacionDesdeSelecciones(15, [{ resultado: 'ganada' }, { resultado: 'anulada' }], 2.22), { estado: 'anulada', retorno: 15 });
  assert.equal(C.liquidacionDesdeSelecciones(15, [{ resultado: 'ganada' }, {}], 2.22), null);
});

test('al liquidar por mercado quedan los resultados de cada pata y el acierto por mercado los cuenta aparte', async () => {
  const db = await nueva();
  const { apuesta, selecciones } = await db.registrarApuesta(boleto(), '2026-12-13T10:00');
  const [a, b] = selecciones;
  await db.liquidar(apuesta.id, { estado: 'perdida', retorno: 0, resultados: [{ id: a.id, resultado: 'ganada' }, { id: b.id, resultado: 'perdida' }] }, '2026-12-14T23:00');
  const d = await db.cargar();
  const lista = d.apuestas.map((x) => Object.assign({}, x, { selecciones: d.selecciones.filter((s) => s.apuesta_id === x.id) }));
  const filas = RP.aciertoPorSeleccion(lista, 'mercado');
  const btts = filas.find((f) => f.nombre === 'ambos anotan (BTTS)');
  const corners = filas.find((f) => f.nombre === 'córners');
  assert.deepEqual([btts.ganadas, btts.n, btts.acierto], [1, 1, 1]);
  assert.deepEqual([corners.ganadas, corners.n, corners.acierto], [0, 1, 0]);
  assert.equal(btts.esperado, null, 'sin cuota propia no hay acierto esperado');
  assert.equal(btts.pequena, true);
  const porQuien = RP.aciertoPorSeleccion(lista, 'mercado_aplica').map((f) => f.nombre);
  assert.ok(porQuien.includes('córners · local'));
  assert.equal(RP.evApuesta(lista[0]), null, 'un builder no se calcula multiplicando probabilidades');
});

test('acierto por selección: ignora las pendientes y calcula lo esperado con las cuotas', () => {
  const l = [
    { selecciones: [{ mercado: '1X2', resultado: 'ganada', cuota: 2 }, { mercado: '1X2', resultado: 'perdida', cuota: 2 }, { mercado: '1X2', resultado: null, cuota: 2 }] },
  ];
  const [f] = RP.aciertoPorSeleccion(l, 'mercado');
  assert.deepEqual([f.n, f.ganadas, f.perdidas], [2, 1, 1]);
  assert.equal(f.acierto, 0.5);
  assert.equal(f.esperado, 0.5);
  assert.equal(f.diferencia, 0);
  assert.throws(() => RP.aciertoPorSeleccion(l, 'nada'));
});

test('la banca actual suma los depósitos y resta los retiros del mes', () => {
  const ctx = { ahora: '2026-12-13T20:00', config: Object.assign({}, R.PARAMETROS_POR_DEFECTO, { banca_mensual: 100 }), apuestas: [], overrides: [], selecciones: [],
    depositos: [{ tipo: 'deposito', monto: 50, fecha: '2026-12-02T10:00' }, { tipo: 'retiro', monto: 30, fecha: '2026-12-05T10:00' }, { tipo: 'retiro', monto: 99, fecha: '2026-11-05T10:00' }] };
  const s = R.situacion(ctx);
  assert.equal(s.retirosMes, 30);
  assert.equal(s.bancaActual, 120);
});
