const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../web/js/datos.js');
const R = require('../web/js/reglas.js');
const RP = require('../web/js/reportes.js');
const E = require('../web/js/exportar.js');

const AHORA = '2026-12-13T20:00';
let hora = 0;
const sel = (n) => ({ partido: `Local${n} vs Visitante${n}`, liga: 'LaLiga', fecha_partido: '2026-12-14T20:00', mercado: '1X2', seleccion: 'Local', cuota: 1.8, prob_propia: '' });
const borrador = (n, extra = {}) => Object.assign({
  casa: 'Casa', stake: 5, fuente: 'tipster', tipster: 'Pedro', confianza: 3, estado_emocional: 'tranquilo', recuperando_perdida: false, selecciones: [sel(n)],
}, extra);

async function nueva() {
  const db = D.crear(D.adaptadorMemoria());
  await db.asegurarConfig(AHORA);
  return db;
}
// registra una apuesta por día (para no chocar con el límite diario) y la liquida
async function registra(db, n, extra, estado) {
  hora += 1;
  const dia = `2026-11-${String((hora % 28) + 1).padStart(2, '0')}`;
  const { apuesta } = await db.registrarApuesta(borrador(n, extra), `${dia}T10:00`);
  if (estado) await db.liquidar(apuesta.id, { estado }, `${dia}T22:00`);
  return apuesta;
}
const tipsters = async (db) => D.catalogoDe(await db.cargar(), 'tipsters');

test('con fuente «tipster» el nombre es obligatorio; con otras fuentes se ignora', async () => {
  const db = await nueva();
  await assert.rejects(db.registrarApuesta(borrador(1, { tipster: '' }), '2026-11-01T10:00'), /tipster/);
  await assert.rejects(db.registrarApuesta(borrador(1, { tipster: '   ' }), '2026-11-01T10:00'), /tipster/);
  const a = await registra(db, 2, { fuente: 'Claude', tipster: 'Fantasma' });
  assert.equal('tipster' in a, false);
  assert.deepEqual(await tipsters(db), []);
});

test('al registrar se guarda el tipster con escritura canónica y se añade a la lista', async () => {
  const db = await nueva();
  const a = await registra(db, 1, { tipster: ' pedro  ' });
  assert.equal(a.tipster, 'pedro');
  const b = await registra(db, 2, { tipster: 'PEDRO' });
  assert.equal(b.tipster, 'pedro', 'reutiliza la escritura ya guardada');
  await registra(db, 3, { tipster: 'Ana' });
  assert.deepEqual(await tipsters(db), ['Ana', 'pedro']);
});

test('sin lista guardada, los tipsters salen del historial', async () => {
  const adaptador = D.adaptadorMemoria();
  const db = D.crear(adaptador);
  await adaptador.guardar([
    ['apuestas', { id: 'a1', fuente: 'tipster', tipster: 'Luis', mes: '2026-11', fecha_hora: '2026-11-01T10:00', estado: 'ganada', stake: 5, ganancia_neta: 5 }],
    ['apuestas', { id: 'a2', fuente: 'tipster', mes: '2026-11', fecha_hora: '2026-11-02T10:00', estado: 'ganada', stake: 5, ganancia_neta: 5 }],
    ['apuestas', { id: 'a3', fuente: 'Claude', tipster: 'Fantasma', mes: '2026-11', fecha_hora: '2026-11-03T10:00', estado: 'ganada', stake: 5, ganancia_neta: 5 }],
  ]);
  assert.deepEqual(await tipsters(db), ['Luis']);
});

test('renombrar: las apuestas no cambian, la lista sí, y se guarda un alias', async () => {
  const db = await nueva();
  const a = await registra(db, 1, { tipster: 'Pedro' }, 'ganada');
  await registra(db, 2, { tipster: 'Ana' }, 'perdida');
  await db.renombrarTipster('Pedro', 'Pedro Pérez');
  const datos = await db.cargar();
  assert.deepEqual(D.catalogoDe(datos, 'tipsters'), ['Ana', 'Pedro Pérez']);
  assert.equal(datos.apuestas.find((x) => x.id === a.id).tipster, 'Pedro', 'la apuesta conserva el nombre con que se guardó');
  assert.deepEqual(datos.ajustes.alias_tipsters, { Pedro: 'Pedro Pérez' });
  const l = datos.log.find((x) => x.tipo === 'catalogo' && x.lista === 'tipsters');
  assert.deepEqual(l.alias, { desde: 'Pedro', hacia: 'Pedro Pérez' });
});

test('después de renombrar, escribir el nombre antiguo registra con el nuevo', async () => {
  const db = await nueva();
  await registra(db, 1, { tipster: 'Pedro' });
  await db.renombrarTipster('Pedro', 'Pedro Pérez');
  const b = await registra(db, 2, { tipster: 'pedro' });
  assert.equal(b.tipster, 'Pedro Pérez');
  assert.deepEqual(await tipsters(db), ['Pedro Pérez']);
});

test('renombrar con el nombre de otro tipster los une; alias en cadena y cambio solo de mayúsculas', async () => {
  const db = await nueva();
  await registra(db, 1, { tipster: 'Pedro' });
  await registra(db, 2, { tipster: 'Pedrito' });
  await registra(db, 3, { tipster: 'Ana' });
  await db.renombrarTipster('Pedrito', 'pedro'); // une con «Pedro»
  assert.deepEqual(await tipsters(db), ['Ana', 'Pedro']);
  await db.renombrarTipster('Pedro', 'Pedro Gómez');
  const alias = (await db.cargar()).ajustes.alias_tipsters;
  assert.equal(R.resolverAlias('Pedrito', alias), 'Pedro Gómez', 'la cadena Pedrito → Pedro → Pedro Gómez se resuelve');
  assert.equal(R.resolverAlias('pedro', alias), 'Pedro Gómez');
  await db.renombrarTipster('Ana', 'ana');
  assert.deepEqual(await tipsters(db), ['ana', 'Pedro Gómez']);
  // un cambio solo de mayúsculas no necesita alias: la lista manda en cómo se muestra el nombre
  assert.equal('Ana' in (await db.cargar()).ajustes.alias_tipsters, false);
});

test('renombrar valida: tipster inexistente, nombre vacío o demasiado largo', async () => {
  const db = await nueva();
  await registra(db, 1, { tipster: 'Pedro' });
  await assert.rejects(db.renombrarTipster('Nadie', 'X'), /no está en la lista/);
  await assert.rejects(db.renombrarTipster('Pedro', '   '), /nuevo nombre/);
  await assert.rejects(db.renombrarTipster('Pedro', 'x'.repeat(61)), /hasta 60/);
});

test('resolverAlias tolera ciclos y nombres vacíos', () => {
  assert.equal(R.resolverAlias('A', { A: 'B', B: 'A' }), 'A');
  assert.equal(R.resolverAlias('A', { a: 'A' }), 'A');
  assert.equal(R.resolverAlias('', { A: 'B' }), '');
  assert.equal(R.resolverAlias(undefined, undefined), '');
  assert.equal(R.resolverAlias('x', { x: 'y', y: 'z', z: 'w' }), 'w');
});

test('quitar un tipster de la lista no cambia las estadísticas', async () => {
  const db = await nueva();
  await registra(db, 1, { tipster: 'Pedro' }, 'ganada');
  await db.guardarCatalogo('tipsters', []);
  const datos = await db.cargar();
  assert.deepEqual(D.catalogoDe(datos, 'tipsters'), []);
  const lista = datos.apuestas.map((a) => Object.assign({}, a, { selecciones: [] }));
  assert.equal(RP.estadisticaTipsters(lista, { alias: {}, catalogo: [] })[0].nombre, 'Pedro');
});

// ---------- estadística ----------

function ap(id, tipster, estado, cuota, patas, extra = {}) {
  const stake = 10;
  const retorno = estado === 'ganada' ? stake * cuota : 0;
  return Object.assign({
    id, fuente: 'tipster', tipster, estado, stake, cuota_total: cuota, mes: '2026-11', fecha_hora: `2026-11-${String(id).padStart(2, '0')}T10:00`,
    ganancia_neta: estado === 'pendiente' ? null : (estado === 'anulada' ? 0 : retorno - stake),
    selecciones: patas.map((r) => ({ resultado: r, cuota })),
  }, extra);
}

test('estadística: acierto por apuesta y por selección, yield, cuota media, racha', () => {
  const lista = [
    ap(1, 'Pedro', 'ganada', 2, ['ganada', 'ganada']),
    ap(2, 'Pedro', 'perdida', 2, ['ganada', 'perdida']),
    ap(3, 'Pedro', 'ganada', 2, ['ganada']),
    ap(4, 'Pedro', 'pendiente', 2, [null]),
    ap(5, 'Pedro', 'anulada', 2, ['anulada']),
    ap(6, 'Ana', 'perdida', 3, ['perdida']),
    { id: 7, fuente: 'Claude', estado: 'ganada', stake: 10, cuota_total: 2, mes: '2026-11', fecha_hora: '2026-11-07T10:00', ganancia_neta: 10, selecciones: [] },
  ];
  const r = RP.estadisticaTipsters(lista, { alias: {}, catalogo: ['Ana', 'Pedro'] });
  assert.deepEqual(r.map((t) => t.nombre), ['Pedro', 'Ana'], 'más apuestas resueltas primero; las que no son de tipster no cuentan');
  const p = r[0];
  assert.equal(p.apuestas, 5);
  assert.equal(p.pendientes, 1);
  assert.equal(p.ganadas, 2);
  assert.equal(p.perdidas, 1);
  assert.ok(Math.abs(p.acierto - 2 / 3) < 1e-9);
  assert.equal(p.selecciones, 5);
  assert.ok(Math.abs(p.aciertoSelecciones - 4 / 5) < 1e-9);
  assert.equal(p.cuotaMedia, 2);
  assert.equal(p.neto, 10);
  assert.ok(Math.abs(p.yield - 10 / 30) < 1e-9);
  assert.deepEqual(p.racha, { tipo: 'ganada', n: 1 });
  assert.equal(p.pequena, true);
  assert.equal(r[1].acierto, 0);
});

test('estadística: los alias juntan el nombre antiguo y el nuevo; muestra pequeña < 30; apuestas sin nombre aparte', () => {
  const lista = [
    ap(1, 'Pedro', 'ganada', 2, ['ganada']),
    ap(2, 'Pedro Pérez', 'perdida', 2, ['perdida']),
    ap(3, 'pedro', 'ganada', 2, ['ganada']),
    ap(4, undefined, 'ganada', 2, ['ganada']),
  ];
  const r = RP.estadisticaTipsters(lista, { alias: { Pedro: 'Pedro Pérez' }, catalogo: ['Pedro Pérez'] });
  const pedro = r.find((t) => t.nombre === 'Pedro Pérez');
  assert.equal(pedro.apuestas, 3);
  assert.equal(pedro.ganadas, 2);
  assert.equal(pedro.perdidas, 1);
  const sin = r.find((t) => t.sinNombre);
  assert.equal(sin.nombre, 'Sin nombre');
  assert.equal(sin.apuestas, 1);
  // 30 decididas ya no es muestra pequeña
  const muchas = Array.from({ length: 30 }, (_, i) => ap(i + 1, 'Luis', i % 2 ? 'ganada' : 'perdida', 2, ['ganada']));
  assert.equal(RP.estadisticaTipsters(muchas)[0].pequena, false);
  assert.equal(RP.estadisticaTipsters(muchas.slice(0, 29))[0].pequena, true);
  assert.deepEqual(RP.estadisticaTipsters([]), []);
});

test('estadística con datos reales de la app: renombrar no parte las cifras del tipster', async () => {
  const db = await nueva();
  await registra(db, 1, { tipster: 'Pedro' }, 'ganada');
  await registra(db, 2, { tipster: 'Pedro' }, 'perdida');
  await db.renombrarTipster('Pedro', 'Pedro Pérez');
  await registra(db, 3, { tipster: 'pedro' }, 'ganada');
  const datos = await db.cargar();
  const porApuesta = new Map();
  datos.selecciones.forEach((s) => { if (!porApuesta.has(s.apuesta_id)) porApuesta.set(s.apuesta_id, []); porApuesta.get(s.apuesta_id).push(s); });
  const lista = datos.apuestas.map((a) => Object.assign({}, a, { selecciones: porApuesta.get(a.id) || [] }));
  const r = RP.estadisticaTipsters(lista, { alias: datos.ajustes.alias_tipsters, catalogo: D.catalogoDe(datos, 'tipsters') });
  assert.equal(r.length, 1);
  assert.equal(r[0].nombre, 'Pedro Pérez');
  assert.equal(r[0].apuestas, 3);
  assert.equal(r[0].ganadas, 2);
});

// ---------- copia ----------

test('los tipsters y los alias viajan en la copia y se unen al importar', async () => {
  const origen = await nueva();
  await registra(origen, 1, { tipster: 'Pedro' }, 'ganada');
  await origen.renombrarTipster('Pedro', 'Pedro Pérez');
  const copia = JSON.parse(JSON.stringify(await origen.exportarCopia(AHORA)));
  assert.deepEqual(copia.ajustes.catalogo_tipsters, ['Pedro Pérez']);
  assert.deepEqual(copia.ajustes.alias_tipsters, { Pedro: 'Pedro Pérez' });

  const destino = await nueva();
  await registra(destino, 9, { tipster: 'Ana' });
  await destino.importarCopia(copia);
  await destino.importarCopia(copia);
  const datos = await destino.cargar();
  assert.deepEqual(D.catalogoDe(datos, 'tipsters'), ['Ana', 'Pedro Pérez'], 'sin «Pedro» suelto');
  assert.deepEqual(datos.ajustes.alias_tipsters, { Pedro: 'Pedro Pérez' });
});

test('importar no pisa los alias que la app ya tiene', async () => {
  const db = await nueva();
  await registra(db, 1, { tipster: 'Pedro' });
  await db.renombrarTipster('Pedro', 'Pedro A');
  await db.importarCopia({ aplicacion: 'registro-de-picks', version: 2, ajustes: { alias_tipsters: { Pedro: 'Otro', Luis: 'Luis B' } } });
  assert.deepEqual((await db.cargar()).ajustes.alias_tipsters, { Pedro: 'Pedro A', Luis: 'Luis B' });
});

test('el CSV lleva la columna tipster', () => {
  const csv = E.csvApuestas([{ id: 'a', fuente: 'tipster', tipster: 'Pedro', selecciones: [] }]);
  const [cab, fila] = csv.split('\r\n');
  assert.ok(cab.split(',').includes('tipster'));
  assert.ok(fila.split(',').includes('Pedro'));
  assert.equal(cab.split(',').length, fila.split(',').length);
});
