const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../web/js/datos.js');
const R = require('../web/js/reglas.js');
const E = require('../web/js/exportar.js');

const AHORA = '2026-12-12T20:00';
const sel = (local, visitante, liga = 'LaLiga', extra = {}) => Object.assign({
  equipo_local: local, equipo_visitante: visitante, liga, fecha_partido: '2026-12-13T20:00', mercado: '1X2', seleccion: 'Local', cuota: 1.8, prob_propia: '',
}, extra);
const borrador = (selecciones, stake = 5) => ({
  casa: 'Casa', stake, fuente: 'análisis propio', confianza: 3, estado_emocional: 'tranquilo', recuperando_perdida: false, selecciones,
});

async function nueva() {
  const db = D.crear(D.adaptadorMemoria());
  await db.asegurarConfig(AHORA);
  return db;
}
const equipos = async (db, liga) => D.equiposDe(await db.cargar(), liga);

test('al registrar se guardan los equipos de cada liga y el partido se compone con ellos', async () => {
  const db = await nueva();
  const { selecciones } = await db.registrarApuesta(borrador([sel('Real Madrid', 'Barcelona', 'LaLiga'), sel('Arsenal', 'Chelsea', 'Premier League')]), '2026-12-11T10:00');
  assert.equal(selecciones[0].partido, 'Real Madrid vs Barcelona');
  assert.equal(selecciones[0].equipo_local, 'Real Madrid');
  assert.deepEqual(await equipos(db, 'LaLiga'), ['Barcelona', 'Real Madrid']);
  assert.deepEqual(await equipos(db, 'Premier League'), ['Arsenal', 'Chelsea']);
  assert.deepEqual(await equipos(db, 'Serie A'), []);
});

test('los equipos son de cada liga: un equipo de otra liga no aparece', async () => {
  const db = await nueva();
  await db.registrarApuesta(borrador([sel('Real Madrid', 'Barcelona', 'LaLiga')]), '2026-12-11T10:00');
  assert.ok(!(await equipos(db, 'Premier League')).includes('Real Madrid'));
  assert.deepEqual(await equipos(db, ''), []);
});

test('escritura canónica: «real madrid» y «BARÇA/Barca» no duplican (ignora mayúsculas y tildes)', async () => {
  const db = await nueva();
  await db.registrarApuesta(borrador([sel('Real Madrid', 'Atlético', 'LaLiga')]), '2026-12-11T10:00');
  const { selecciones } = await db.registrarApuesta(borrador([sel(' real  madrid ', 'ATLETICO', ' laliga ')]), '2026-12-11T12:00');
  assert.equal(selecciones[0].equipo_local, 'Real Madrid');
  assert.equal(selecciones[0].equipo_visitante, 'Atlético');
  assert.equal(selecciones[0].liga, 'LaLiga');
  assert.equal(selecciones[0].partido, 'Real Madrid vs Atlético');
  assert.deepEqual(await equipos(db, 'laliga'), ['Atlético', 'Real Madrid']);
});

test('sin lista guardada los equipos salen del historial (incluye apuestas antiguas «A vs B»)', async () => {
  const adaptador = D.adaptadorMemoria();
  const db = D.crear(adaptador);
  await db.asegurarConfig(AHORA);
  await adaptador.guardar([
    ['apuestas', { id: 'a1', casa: 'X', mes: '2026-11', fecha_hora: '2026-11-01T10:00', estado: 'ganada', stake: 5, ganancia_neta: 5 }],
    ['selecciones', { id: 's1', apuesta_id: 'a1', liga: 'UEFA Nations League', partido: 'Bélgica vs Italia' }],
    ['selecciones', { id: 's2', apuesta_id: 'a1', liga: 'uefa nations league', partido: 'Turquía - Georgia' }],
    ['selecciones', { id: 's3', apuesta_id: 'a1', liga: 'UEFA Nations League', partido: 'sin separador' }],
    ['selecciones', { id: 's4', apuesta_id: 'a1', liga: 'Serie A', partido: 'Inter vs Milan' }],
  ]);
  assert.deepEqual(await equipos(db, 'UEFA Nations League'), ['Bélgica', 'Georgia', 'Italia', 'Turquía']);
  assert.deepEqual(await equipos(db, 'Serie A'), ['Inter', 'Milan']);
});

test('editar la lista de una liga: guarda, valida y no toca las apuestas', async () => {
  const db = await nueva();
  const { selecciones } = await db.registrarApuesta(borrador([sel('Real Madrid', 'Barcelona', 'LaLiga')]), '2026-12-11T10:00');
  await db.guardarEquipos('LaLiga', ['Real Madrid CF', 'Barcelona', 'Sevilla']);
  assert.deepEqual(await equipos(db, 'LaLiga'), ['Barcelona', 'Real Madrid CF', 'Sevilla']);
  assert.equal((await db.cargar()).selecciones.find((s) => s.id === selecciones[0].id).equipo_local, 'Real Madrid', 'la apuesta conserva su nombre');
  await assert.rejects(db.guardarEquipos('LaLiga', ['A', ' a ']), /repetido/);
  await assert.rejects(db.guardarEquipos('LaLiga', ['x'.repeat(61)]), /hasta 60/);
  await assert.rejects(db.guardarEquipos('', ['A']), /liga/);
  assert.deepEqual(await db.guardarEquipos('LaLiga', ['  ', 'Girona']), ['Girona']);
});

test('quitar todos los equipos de una liga la deja vacía (no vuelve a salir del historial)', async () => {
  const db = await nueva();
  await db.registrarApuesta(borrador([sel('Real Madrid', 'Barcelona', 'LaLiga')]), '2026-12-11T10:00');
  await db.guardarEquipos('LaLiga', []);
  assert.deepEqual(await equipos(db, 'LaLiga'), []);
});

test('la edición de equipos queda en el registro de cambios', async () => {
  const db = await nueva();
  await db.guardarEquipos('Serie A', ['Inter', 'Milan']);
  const e = (await db.cargar()).log.find((l) => l.tipo === 'catalogo' && l.lista === 'equipos');
  assert.equal(e.liga, 'Serie A');
  assert.deepEqual(e.despues, ['Inter', 'Milan']);
});

test('los equipos viajan en la copia y se unen al importar sin pisar los de la app', async () => {
  const origen = await nueva();
  await origen.registrarApuesta(borrador([sel('Real Madrid', 'Barcelona', 'LaLiga')]), '2026-12-11T10:00');
  await origen.guardarEquipos('LaLiga', ['Barcelona', 'Real Madrid', 'Sevilla']);
  const copia = JSON.parse(JSON.stringify(await origen.exportarCopia(AHORA)));
  assert.ok(copia.ajustes.catalogo_equipos.LaLiga.includes('Sevilla'));

  const destino = await nueva();
  await destino.registrarApuesta(borrador([sel('Valencia', 'Betis', 'LaLiga')]), '2026-12-10T10:00');
  await destino.importarCopia(copia);
  await destino.importarCopia(copia);
  assert.deepEqual(await equipos(destino, 'LaLiga'), ['Barcelona', 'Betis', 'Real Madrid', 'Sevilla', 'Valencia']);
});

test('reglas: con equipos se piden local y visitante, y no pueden ser el mismo', () => {
  const ctx = { config: R.PARAMETROS_POR_DEFECTO, apuestas: [], selecciones: [], depositos: [], overrides: [], ahora: AHORA };
  const evalua = (s) => R.evaluarApuesta(borrador([Object.assign({ partido: '' }, s)]), ctx);
  const codigos = (r) => r.errores.map((e) => e.codigo);
  const sinLocal = evalua(sel('', 'Barcelona'));
  assert.ok(codigos(sinLocal).includes('equipo_local'));
  assert.ok(!codigos(sinLocal).includes('equipo_visitante'));
  assert.ok(codigos(evalua(sel('Real Madrid', ''))).includes('equipo_visitante'));
  assert.ok(codigos(evalua(sel('Real Madrid', ' real  MADRID '))).includes('equipos_iguales'));
  assert.equal(evalua(Object.assign(sel('Real Madrid', 'Barcelona'), { partido: 'Real Madrid vs Barcelona' })).ok, true);
});

test('reglas: separarPartido reconoce vs, guion y raya; partidosRecientes trae local y visitante', () => {
  assert.deepEqual(R.separarPartido('Bélgica vs Italia'), { local: 'Bélgica', visitante: 'Italia' });
  assert.deepEqual(R.separarPartido('Turquía - Georgia'), { local: 'Turquía', visitante: 'Georgia' });
  assert.deepEqual(R.separarPartido('Francia – Ucrania'), { local: 'Francia', visitante: 'Ucrania' });
  assert.equal(R.separarPartido('Solo un nombre'), null);
  assert.equal(R.separarPartido('A vs B vs C'), null);
  const lista = [
    { id: '1', fecha_hora: '2026-12-12T09:00', selecciones: [
      { partido: 'Real Madrid vs Barcelona', equipo_local: 'Real Madrid', equipo_visitante: 'Barcelona', liga: 'LaLiga', fecha_partido: '2026-12-12T20:00' },
      { partido: 'Inter - Milan', liga: 'Serie A', fecha_partido: '2026-12-12T18:00' },
      { partido: 'Raro', liga: 'X', fecha_partido: '' },
    ] },
  ];
  const r = R.partidosRecientes(lista, AHORA);
  assert.equal(r[0].equipo_local, 'Real Madrid');
  assert.equal(r[0].equipo_visitante, 'Barcelona');
  assert.equal(r[1].equipo_local, 'Inter');
  assert.equal(r[1].equipo_visitante, 'Milan');
  assert.equal(r[2].equipo_local, 'Raro');
  assert.equal(r[2].equipo_visitante, '');
});

test('el CSV lleva equipo local y visitante de cada selección', () => {
  const csv = E.csvApuestas([{ id: 'a', selecciones: [{ partido: 'A vs B', equipo_local: 'A', equipo_visitante: 'B' }] }]);
  const [cab, fila] = csv.split('\r\n');
  assert.ok(cab.includes('equipo_local_1') && cab.includes('equipo_visitante_1'));
  assert.equal(cab.split(',').length, fila.split(',').length);
});
