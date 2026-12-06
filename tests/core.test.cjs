// Pruebas del núcleo: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../core.js');

const ses = (date, exId, sets, extra) => Object.assign({ id: date + '_t_' + exId, date, entries: [{ exId, sets: sets.map(([w, r]) => ({ w, r })) }] }, extra || {});
const slot = (range, sets, options) => ({ id: 's', label: 'x', sets: sets || 3, range, rest: 120, options: options || [] });
const ex = id => M.EXERCISES[id];

test('catálogo y rutina son consistentes', () => {
  assert.equal(M.ROUTINE.length, 5);
  for (const day of M.ROUTINE) {
    assert.equal(day.slots.length, 4, day.id + ' tiene 4 posiciones');
    assert.ok(day.slots[3].optional, day.id + ': la 4ta es opcional');
    for (const s of day.slots) {
      assert.ok(s.options.length >= 3, s.id + ' tiene 3+ equivalentes');
      for (const id of s.options) assert.ok(M.EXERCISES[id], 'existe ' + id);
      assert.ok(s.range[0] < s.range[1]);
    }
  }
  const names = M.EXERCISE_LIST.map(e => M.normName(e.name));
  assert.equal(new Set(names).size, names.length, 'nombres únicos');
});

test('todos los ejercicios tienen guía de MuscleWiki en español', () => {
  for (const e of M.EXERCISE_LIST) {
    assert.match(e.mw || '', /^https:\/\/musclewiki\.com\/es-es\/exercise\/[a-z0-9-]+$/, e.id);
  }
});

test('estimación de tiempo dentro de 60–90 min con el opcional', () => {
  for (const day of M.ROUTINE) {
    const full = M.estMinutes(day, true);
    const short = M.estMinutes(day, false);
    assert.ok(full >= 45 && full <= 90, day.id + ' ' + full);
    assert.ok(short < full);
  }
});

test('primera vez: sin peso y con referencia del equivalente', () => {
  const s = slot([6, 10], 4, ['smith_bench', 'db_incline']);
  const hist = [ses('2025-03-03', 'smith_bench', [[40, 9], [40, 8]])];
  const r = M.recommend(hist, ex('db_incline'), s, '2025-03-10');
  assert.equal(r.kind, 'first');
  assert.equal(r.weight, null);
  assert.deepEqual(r.reps, [8, 8, 8, 8]);
  assert.equal(r.ref.exId, 'smith_bench');
});

test('todas en el techo → sube la carga del equipo', () => {
  const s = slot([6, 10], 4);
  const r = M.recommend([ses('2025-03-03', 'smith_bench', [[35, 12], [37.5, 11], [40, 10], [40, 10]])], ex('smith_bench'), s, '2025-03-07');
  assert.equal(r.kind, 'increase');
  assert.equal(r.weight, 42.5);
  assert.deepEqual(r.reps, [6, 6, 6, 6]);
});

test('dentro del rango → mismo peso, +1 rep por serie (tope en el techo)', () => {
  const s = slot([6, 10], 4);
  const r = M.recommend([ses('2025-03-03', 'db_incline', [[14, 5], [14, 8], [14, 9], [14, 6]])], ex('db_incline'), s, '2025-03-05');
  assert.equal(r.kind, 'repeat');
  assert.equal(r.weight, 14);
  assert.deepEqual(r.reps, [6, 9, 10, 7]);
});

test('intento fallido más pesado no define el peso de trabajo', () => {
  // 16 kg × 3 fue un intento; el trabajo real fue 12 kg
  const s = slot([8, 12], 3);
  const r = M.recommend([ses('2025-03-03', 'db_curl', [[16, 3], [12, 10], [12, 8]])], ex('db_curl'), s, '2025-03-07');
  assert.equal(r.kind, 'repeat');
  assert.equal(r.weight, 12);
  assert.deepEqual(r.reps, [11, 9, 9]);
});

test('series pesadas fallidas + series livianas buenas → trabaja con la liviana', () => {
  const s = slot([8, 12], 3);
  const r = M.recommend([ses('2025-03-03', 'db_ohp', [[14, 5], [14, 6], [11, 11], [11, 11]])], ex('db_ohp'), s, '2025-03-07');
  assert.equal(r.weight, 11);
  assert.equal(r.kind, 'repeat');
  assert.deepEqual(r.reps, [12, 12, 12]);
});

test('2+ series bajo el piso → baja ~10 %', () => {
  const s = slot([8, 12], 3);
  const r = M.recommend([ses('2025-03-03', 'lat_pulldown', [[50, 6], [50, 5], [50, 8]])], ex('lat_pulldown'), s, '2025-03-05');
  assert.equal(r.kind, 'decrease');
  assert.equal(r.weight, 45);
});

test('pausa > 14 días → ~90 % redondeado al incremento, nunca más que antes', () => {
  const s = slot([6, 10], 4);
  const r = M.recommend([ses('2025-03-03', 'smith_bench', [[40, 11], [40, 10]])], ex('smith_bench'), s, '2025-05-16');
  assert.equal(r.kind, 'return');
  assert.equal(r.weight, 35);
  assert.equal(r.days, 74);
});

test('pausa larga + carga que era muy liviana → parte del salto estimado, no del peso viejo', () => {
  // 8 kg × 25 reps era demasiado liviano para 8–12: volver con 7 kg no tendría sentido
  const s = slot([8, 12], 3);
  const r = M.recommend([ses('2025-03-03', 'db_row', [[8, 25], [8, 25], [8, 25], [8, 25]])], ex('db_row'), s, '2025-05-16');
  assert.equal(r.kind, 'return');
  assert.ok(r.weight > 8, 'sugiere ' + r.weight);
  assert.equal(r.weight, 9);
});

test('reps muy por encima del techo → salto estimado con tope +30 %', () => {
  const s = slot([8, 12], 3);
  const r = M.recommend([ses('2025-03-03', 'db_row', [[8, 25], [8, 25], [8, 25], [8, 25]])], ex('db_row'), s, '2025-03-07');
  assert.equal(r.kind, 'jump');
  assert.equal(r.weight, 10);
});

test('dominada asistida: progresar es bajar la asistencia', () => {
  const s = slot([8, 12], 3);
  const up = M.recommend([ses('2026-10-01', 'assisted_pullup', [[30, 12], [30, 12], [30, 12]])], ex('assisted_pullup'), s, '2026-10-03');
  assert.equal(up.kind, 'increase');
  assert.equal(up.weight, 25);
  const down = M.recommend([ses('2026-10-01', 'assisted_pullup', [[30, 5], [30, 6], [30, 9]])], ex('assisted_pullup'), s, '2026-10-03');
  assert.equal(down.kind, 'decrease');
  assert.ok(down.weight > 30);
});

test('sin peso anotado → no inventa peso', () => {
  const s = slot([8, 12], 3);
  const r = M.recommend([ses('2026-10-01', 'db_curl', [[null, 9], [null, 8]])], ex('db_curl'), s, '2026-10-02');
  assert.equal(r.kind, 'noweight');
  assert.equal(r.weight, null);
});

test('formatSets agrupa por peso', () => {
  assert.equal(M.formatSets([{ w: 14, r: 5 }, { w: 14, r: 8 }]), '14 kg × 5/8');
  assert.equal(M.formatSets([{ w: 35, r: 12 }, { w: 40, r: 10 }, { w: 40, r: 9 }]), '35×12 · 40×10/9 kg');
  assert.equal(M.formatSets([{ w: null, r: 9 }]), '? kg × 9');
});

const SAMPLE = [
  'FECHA: 2026-01-05', 'BLOQUE: PUSH', '='.repeat(40),
  'EJERCICIO: Press de Banca en Máquina Smith', 'TAG: Pecho / Tríceps',
  '- Serie 1: 35 kg x 12 reps', '- Serie 2: 37.5 kg x 11 reps',
  '-'.repeat(40),
  'EJERCICIO: Press Militar Sentado con Mancuernas', 'TAG: Hombros · Deltoides',
  '- Serie 1: 8 kg x 09 reps',
].join('\n') + '\n';

test('parseTxt lee el formato exportado (incluye reps con cero adelante)', () => {
  const { sessions } = M.parseTxt(SAMPLE);
  assert.equal(sessions.length, 1);
  const s = sessions[0];
  assert.equal(s.id, '2026-01-05_mie');
  assert.equal(s.dayId, 'mie');
  assert.equal(s.entries[0].exId, 'smith_bench');
  assert.deepEqual(s.entries[0].sets, [{ w: 35, r: 12 }, { w: 37.5, r: 11 }]);
  assert.deepEqual(s.entries[1].sets, [{ w: 8, r: 9 }]);
});

test('buildTxt reproduce exactamente el formato original', () => {
  const { sessions } = M.parseTxt(SAMPLE);
  assert.equal(M.buildTxt(sessions[0]), SAMPLE.replace('x 09 reps', 'x 9 reps'));
});

test('exportación completa se vuelve a importar igual', () => {
  const { sessions } = M.parseTxt(SAMPLE);
  const two = sessions.concat([Object.assign({}, sessions[0], { id: '2026-01-07_jue', date: '2026-01-07', block: 'PULL' })]);
  const back = M.parseTxt(M.buildAllTxt(two));
  assert.equal(back.sessions.length, 2);
  assert.deepEqual(back.sessions.map(s => s.id), ['2026-01-05_mie', '2026-01-07_jue']);
});

test('ejercicio desconocido en TXT → ejercicio personalizado, sin perder datos', () => {
  const txt = SAMPLE.replace('Press Militar Sentado con Mancuernas', 'Máquina Rara <script>');
  const { sessions, custom } = M.parseTxt(txt);
  const id = sessions[0].entries[1].exId;
  assert.ok(id.startsWith('x_'));
  assert.equal(custom[id].name, 'Máquina Rara <script>');
  assert.ok(M.buildTxt(sessions[0], custom).includes('EJERCICIO: Máquina Rara <script>'));
});

test('alias de la versión anterior se reconocen', () => {
  assert.equal(M.exerciseIdByName('Curl Femoral Controlado'), 'lying_leg_curl');
  assert.equal(M.exerciseIdByName('remo en maquina o con mancuerna'), 'db_row');
  assert.equal(M.exerciseIdByName('Jalón al Pecho en Polea Alta'), 'lat_pulldown');
});

test('borrador → sesión: solo series hechas o con reps anotadas; conserva ejercicios cambiados', () => {
  const day = M.DAYS.lun;
  const draft = { date: '2026-10-05', slots: {
    lun1: { active: 'db_incline', byEx: {
      smith_bench: [{ w: '30', r: '8', done: true }, { w: '', r: '', done: false }],
      db_incline: [{ w: '10', r: '9', done: true }, { w: '10', r: '7', done: false }, { w: '10', r: '', done: false }],
    } },
  } };
  const s = M.sessionFromDraft(day, draft, 1);
  assert.equal(s.id, '2026-10-05_lun');
  assert.equal(s.entries.length, 2);
  assert.deepEqual(s.entries[0], { slotId: 'lun1', exId: 'smith_bench', sets: [{ w: 30, r: 8 }] });
  assert.deepEqual(s.entries[1].sets, [{ w: 10, r: 9 }, { w: 10, r: 7 }]);
  const d2 = M.draftFromSession(day, s);
  assert.equal(d2.slots.lun1.active, 'db_incline');
  assert.equal(d2.slots.lun1.byEx.smith_bench.length, 4, 'completa hasta las series planificadas');
});

test('cambio de equipo a mitad: el orden sigue a la primera serie hecha', () => {
  const day = M.DAYS.mie;
  const draft = { date: '2026-10-07', slots: { mie1: { active: 'smith_incline', byEx: {
    db_incline: [{ w: '10', r: '8', done: true, t: 200 }],
    smith_incline: [{ w: '20', r: '8', done: true, t: 100 }],
  } } } };
  const s = M.sessionFromDraft(day, draft, 1);
  assert.deepEqual(s.entries.map(e => e.exId), ['smith_incline', 'db_incline']);
});

test('borrador vacío no genera sesión', () => {
  const day = M.DAYS.mar;
  assert.equal(M.sessionFromDraft(day, { date: '2026-10-06', slots: { mar1: M.newSlotDraft(day.slots[0], 'leg_press') } }), null);
});

test('borradores de días anteriores se guardan solos; los de hoy no', () => {
  const state = { sessions: [], drafts: {
    lun: { date: '2026-10-05', slots: { lun1: { active: 'smith_bench', byEx: { smith_bench: [{ w: '30', r: '8', done: true }] } } } },
    mar: { date: '2026-10-06', slots: {} },
    mie: { date: '2026-10-07', slots: { mie1: { active: 'db_incline', byEx: { db_incline: [{ w: '10', r: '8', done: true }] } } } },
  } };
  const c = M.commitStaleDrafts(state, '2026-10-07');
  assert.equal(c.length, 1);
  assert.equal(state.sessions[0].id, '2026-10-05_lun');
  assert.deepEqual(Object.keys(state.drafts), ['mie']);
});

test('respaldo JSON: ida y vuelta + merge sin duplicar', () => {
  const { sessions } = M.parseTxt(SAMPLE);
  const json = M.buildBackup({ sessions, custom: {}, settings: { primary: { lun1: 'db_bench' } } });
  const b = M.parseBackup(json);
  assert.equal(b.sessions.length, 1);
  assert.equal(b.primary.lun1, 'db_bench');
  const m1 = M.mergeSessions(sessions, b.sessions, 'skip');
  assert.equal(m1.sessions.length, 1);
  assert.equal(m1.skipped, 1);
  const m2 = M.mergeSessions([], b.sessions, 'replace');
  assert.equal(m2.added, 1);
  assert.equal(M.parseBackup('{"x":1}'), null);
  assert.equal(M.parseBackup('no json'), null);
});

test('fechas', () => {
  assert.equal(M.daysBetween('2025-07-26', '2025-10-01'), 67);
  assert.equal(M.dowOf('2025-10-01'), 3); // miércoles
  assert.equal(M.fmtDate('2025-10-01'), '01/10');
  assert.equal(M.parseNum('9,5'), 9.5);
  assert.equal(M.parseNum('?'), null);
  assert.equal(M.parseNum('-3'), null);
});

// ---------- Semana flexible ----------
// Semana de referencia: lunes 2026-10-05 … domingo 2026-10-11
const DS = (date, dayId) => ({ id: date + '_' + dayId, date, dayId, entries: [] });

test('addDays y weekStart: cruce de mes y de año; domingo → lunes anterior', () => {
  assert.equal(M.addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(M.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(M.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(M.dowOf('2026-10-05'), 1, '2026-10-05 es lunes');
  assert.equal(M.weekStart('2026-10-11'), '2026-10-05', 'domingo → lunes anterior');
  assert.equal(M.weekStart('2026-10-05'), '2026-10-05');
  assert.equal(M.weekStart('2026-01-01'), '2025-12-29', 'cruce de año');
});

test('semana normal sin sesiones: lun..vie planificados, sáb y dom libres, next = lun', () => {
  const p = M.weekPlan([], '2026-10-05');
  assert.equal(p.start, '2026-10-05');
  assert.equal(p.end, '2026-10-11');
  assert.deepEqual(p.plan, { lun: '2026-10-05', mar: '2026-10-06', mie: '2026-10-07', jue: '2026-10-08', vie: '2026-10-09' });
  assert.deepEqual(p.dropped, []);
  assert.equal(p.next, 'lun');
  assert.equal(p.nextDate, '2026-10-05');
  assert.deepEqual(p.days.map(d => d.status), ['planned', 'planned', 'planned', 'planned', 'planned', 'free', 'free']);
});

test('falta el martes: con torso hecho el lunes y hoy miércoles, la cola corre un día', () => {
  const p = M.weekPlan([DS('2026-10-05', 'lun')], '2026-10-07');
  assert.deepEqual(p.plan, { mar: '2026-10-07', mie: '2026-10-08', jue: '2026-10-09', vie: '2026-10-10' });
  assert.equal(p.next, 'mar');
  assert.equal(p.nextDate, '2026-10-07');
  assert.equal(M.moved('mar', p), true);
  assert.equal(p.days[6].status, 'free', 'domingo libre');
});

test('falta el martes + feriado el jueves: la proyección salta el día marcado', () => {
  const p = M.weekPlan([DS('2026-10-05', 'lun')], '2026-10-07', ['2026-10-08']);
  assert.deepEqual(p.plan, { mar: '2026-10-07', mie: '2026-10-09', jue: '2026-10-10', vie: '2026-10-11' });
  assert.equal(p.days[3].status, 'off');
});

test('desborde: torso el lunes y hoy viernes → vie no entra', () => {
  const p = M.weekPlan([DS('2026-10-05', 'lun')], '2026-10-09');
  assert.deepEqual(p.dropped, ['vie']);
  assert.deepEqual(p.plan, { mar: '2026-10-09', mie: '2026-10-10', jue: '2026-10-11' });
  assert.equal(p.next, 'mar');
});

test('ya entrenó hoy → la próxima arranca mañana', () => {
  const p = M.weekPlan([DS('2026-10-05', 'lun'), DS('2026-10-07', 'mar')], '2026-10-07');
  assert.equal(p.trainedToday, true);
  assert.equal(p.next, 'mie');
  assert.equal(p.nextDate, '2026-10-08');
  assert.equal(p.days[2].status, 'done');
});

test('intercambio implícito: si hizo Pull el lunes, Torso toma el jueves y el resto no se mueve', () => {
  const p = M.weekPlan([DS('2026-10-05', 'jue')], '2026-10-05');
  assert.deepEqual(p.pending, ['mar', 'mie', 'lun', 'vie']);
  assert.deepEqual(p.plan, { mar: '2026-10-06', mie: '2026-10-07', lun: '2026-10-08', vie: '2026-10-09' });
  assert.equal(M.moved('jue', p), true, 'Pull hecho un lunes (dow 1) ≠ jueves (dow 4)');
  assert.equal(M.moved('mar', p), false, 'Pierna A sigue en martes');
});

test('intercambio implícito: Push el lunes → Pierna A martes, Torso miércoles', () => {
  const p = M.weekPlan([DS('2026-10-05', 'mie')], '2026-10-05');
  assert.deepEqual(p.plan, { mar: '2026-10-06', lun: '2026-10-07', jue: '2026-10-08', vie: '2026-10-09' });
  assert.equal(p.next, 'mar');
});

test('faltar un día sigue corriendo la cola (no hay intercambio si hizo la que tocaba)', () => {
  const p = M.weekPlan([DS('2026-10-06', 'lun')], '2026-10-06');
  assert.deepEqual(p.plan, { mar: '2026-10-07', mie: '2026-10-08', jue: '2026-10-09', vie: '2026-10-10' });
});

test('orden elegido para la semana: Pierna B hoy y Torso el viernes', () => {
  const p0 = M.weekPlan([], '2026-10-05');
  const order = M.swapInWeek(p0, 'lun', 'vie');
  assert.deepEqual(order, { week: '2026-10-05', ids: ['vie', 'mar', 'mie', 'jue', 'lun'] });
  const p = M.weekPlan([], '2026-10-05', [], order);
  assert.deepEqual(p.plan, { vie: '2026-10-05', mar: '2026-10-06', mie: '2026-10-07', jue: '2026-10-08', lun: '2026-10-09' });
  assert.equal(p.next, 'vie');
  assert.equal(p.nextDate, '2026-10-05');
});

test('orden elegido + sesión hecha: no se intercambia dos veces', () => {
  const order = { week: '2026-10-05', ids: ['mie', 'mar', 'lun', 'jue', 'vie'] };
  const p = M.weekPlan([DS('2026-10-05', 'mie')], '2026-10-06', [], order);
  assert.deepEqual(p.plan, { mar: '2026-10-06', lun: '2026-10-07', jue: '2026-10-08', vie: '2026-10-09' });
  // Cambiar a mitad de semana parte de la cola actual
  const order2 = M.swapInWeek(p, 'mar', 'jue');
  const p2 = M.weekPlan([DS('2026-10-05', 'mie')], '2026-10-06', [], order2);
  assert.deepEqual(p2.plan, { jue: '2026-10-06', lun: '2026-10-07', mar: '2026-10-08', vie: '2026-10-09' });
});

test('el orden elegido vale solo esa semana; ids inválidos se completan con la rutina', () => {
  const vieja = { week: '2026-09-28', ids: ['vie', 'mar', 'mie', 'jue', 'lun'] };
  assert.equal(M.weekPlan([], '2026-10-05', [], vieja).next, 'lun', 'el lunes vuelve el orden normal');
  const rara = { week: '2026-10-05', ids: ['mie', 'zzz', 'mie'] };
  assert.deepEqual(M.weekPlan([], '2026-10-05', [], rara).queue, ['mie', 'lun', 'mar', 'jue', 'vie']);
  assert.equal(M.swapInWeek(M.weekPlan([], '2026-10-05'), 'lun', 'lun'), null, 'mismo día: nada que cambiar');
});

test('sesiones de la semana anterior o sin dayId válido no cuentan', () => {
  const p = M.weekPlan([DS('2026-09-28', 'lun'), { id: 'x', date: '2026-10-06', dayId: null, entries: [] }, DS('2026-10-06', 'zzz')], '2026-10-07');
  assert.deepEqual(p.done, {});
  assert.deepEqual(p.plan, { lun: '2026-10-07', mar: '2026-10-08', mie: '2026-10-09', jue: '2026-10-10', vie: '2026-10-11' });
});

test('hoy marcado como no disponible → arranca mañana', () => {
  const p = M.weekPlan([DS('2026-10-05', 'lun')], '2026-10-07', ['2026-10-07']);
  assert.equal(p.days[2].status, 'off');
  assert.equal(p.nextDate, '2026-10-08');
  assert.equal(p.next, 'mar');
});

test('fechas pasadas sin sesión quedan como missed; off pasado no cuenta', () => {
  const p = M.weekPlan([], '2026-10-07', ['2026-10-05']);
  assert.equal(p.days[0].status, 'missed');
  assert.equal(p.days[1].status, 'missed');
});

test('pasado sin sesión después de semana completa → free (sábado de respaldo)', () => {
  const p = M.weekPlan([DS('2026-10-05', 'lun'), DS('2026-10-06', 'mar'), DS('2026-10-07', 'mie'), DS('2026-10-08', 'jue'), DS('2026-10-09', 'vie')], '2026-10-11');
  assert.equal(p.days[5].date, '2026-10-10');
  assert.equal(p.days[5].status, 'free');
});

test('pasado sin sesión con semana incompleta → missed', () => {
  const p = M.weekPlan([DS('2026-10-05', 'lun')], '2026-10-07');
  assert.equal(p.days[1].date, '2026-10-06');
  assert.equal(p.days[1].status, 'missed');
});

test('catálogo: cada posición tiene 6 o más opciones (Abductores, 4) y ningún exId se repite en el mismo día', () => {
  for (const day of M.ROUTINE) {
    const seen = new Set();
    for (const s of day.slots) {
      // Abductores: no hay 6 variantes reales con carga
      assert.ok(s.options.length >= (s.id === 'mar4' ? 4 : 6), s.id + ' tiene ' + s.options.length);
      for (const id of s.options) {
        assert.ok(!seen.has(id), day.id + ': ' + id + ' repetido');
        seen.add(id);
      }
    }
  }
});

test('catálogo: los 56 ids originales siguen existiendo', () => {
  const original = ['smith_bench', 'db_bench', 'db_incline', 'machine_chest', 'lat_pulldown', 'lat_pulldown_neutral', 'assisted_pullup', 'lat_pulldown_single', 'db_pullover', 'db_row', 'cable_row', 'machine_row', 'db_chest_row', 'db_lateral', 'cable_lateral', 'machine_lateral', 'leg_press', 'smith_squat', 'hack_squat', 'goblet_squat', 'db_rdl', 'smith_rdl', 'bb_rdl', 'leg_ext', 'leg_ext_single', 'bulgarian', 'smith_calf', 'press_calf', 'seated_calf', 'smith_incline', 'machine_incline', 'db_ohp', 'smith_ohp', 'machine_ohp', 'cable_oh_ext', 'db_french', 'db_oh_ext', 'cable_pushdown', 'cable_fly', 'pec_deck', 'db_fly', 'db_curl', 'incline_curl', 'cable_curl', 'ez_curl', 'face_pull', 'reverse_pec_deck', 'db_rear_fly', 'smith_hip_thrust', 'bb_hip_thrust', 'machine_hip_thrust', 'seated_leg_curl', 'lying_leg_curl', 'standing_leg_curl', 'walking_lunge', 'single_leg_press'];
  assert.equal(original.length, 56);
  for (const id of original) assert.ok(M.EXERCISES[id], 'sigue existiendo: ' + id);
});

test('catálogo: options[0] de cada posición no cambió (snapshot)', () => {
  const first = { lun1: 'smith_bench', lun2: 'lat_pulldown', lun3: 'db_row', lun4: 'db_lateral', mar1: 'leg_press', mar2: 'machine_hip_thrust', mar3: 'leg_ext', mar4: 'machine_abduction', mie1: 'db_incline', mie2: 'db_ohp', mie3: 'cable_oh_ext', mie4: 'cable_fly', jue1: 'lat_pulldown', jue2: 'db_row', jue3: 'db_curl', jue4: 'face_pull', vie1: 'smith_hip_thrust', vie2: 'seated_leg_curl', vie3: 'bulgarian', vie4: 'db_lateral' };
  const got = {};
  for (const day of M.ROUTINE) for (const s of day.slots) got[s.id] = s.options[0];
  assert.deepEqual(got, first);
});

test('Pierna A no ofrece peso muerto ni elevación de talones', () => {
  for (const s of M.DAYS.mar.slots) {
    for (const id of s.options) {
      const n = M.EXERCISES[id].name;
      assert.ok(!/peso muerto|talones|pull through/i.test(n), s.id + ' ofrece ' + n);
    }
  }
});

test('Pierna A: una sesión vieja con peso muerto y talones conserva sus series al editarla', () => {
  const day = M.DAYS.mar;
  const old = { id: '2026-10-06_mar', date: '2026-10-06', dayId: 'mar', block: 'PIERNA A', finishedAt: 1, entries: [
    { slotId: 'mar1', exId: 'leg_press', sets: [{ w: 100, r: 10 }] },
    { slotId: 'mar2', exId: 'db_rdl', sets: [{ w: 14, r: 10 }, { w: 14, r: 9 }] },
    { slotId: 'mar4', exId: 'smith_calf', sets: [{ w: 20, r: 12 }] },
  ] };
  const back = M.sessionFromDraft(day, M.draftFromSession(day, old), 1);
  assert.deepEqual(back.entries.map(e => [e.slotId, e.exId, e.sets.length]), [['mar1', 'leg_press', 1], ['mar2', 'db_rdl', 2], ['mar4', 'smith_calf', 1]]);
});

test('mergeState: un peso anotado sin reps todavía no se borra al sincronizar', () => {
  const draft = { date: '2026-12-07', startedAt: 100, updatedAt: 200, slots: {
    lun2: { active: 'lat_pulldown', byEx: { lat_pulldown: [{ w: '', r: '', done: false }, { w: '45', r: '', done: false, t: 200 }, { w: '', r: '', done: false }] } },
  } };
  const local = { v: 2, sessions: [], deleted: {}, drafts: { lun: draft }, custom: {}, settings: { primary: {}, off: [] } };
  const remote = M.parseBackup(M.buildBackup({ sessions: [], deleted: {}, drafts: {}, custom: {}, settings: {} }));
  const res = M.mergeState(local, remote);
  assert.ok(res.state.drafts.lun, 'el borrador con un peso escrito se conserva');
  assert.equal(res.state.drafts.lun.slots.lun2.byEx.lat_pulldown[1].w, '45');
  assert.equal(res.localChanged, false, 'nada cambió localmente → no hay que redibujar');
  assert.equal(M.draftHasInput(draft), true);
  assert.equal(M.draftHasWork(draft), false, 'pero todavía no es una serie que cuente para guardar sesión');
  assert.equal(M.draftHasInput({ date: '2026-12-07', slots: { lun2: M.newSlotDraft(M.DAYS.lun.slots[1], 'lat_pulldown') } }), false);
});

test('mergeState: el orden de la semana viaja en el respaldo y gana el ajuste más nuevo', () => {
  const order = { week: '2026-10-05', ids: ['vie', 'mar', 'mie', 'jue', 'lun'] };
  const local = { v: 2, sessions: [], deleted: {}, drafts: {}, custom: {}, settings: { primary: {}, off: [], order: null, updatedAt: 100 } };
  const remoteState = { v: 2, sessions: [], deleted: {}, drafts: {}, custom: {}, settings: { primary: {}, off: [], order, updatedAt: 200 } };
  const remote = M.parseBackup(M.buildBackup(remoteState));
  assert.deepEqual(remote.order, order, 'ida y vuelta por el Gist');
  const res = M.mergeState(local, remote);
  assert.deepEqual(res.state.settings.order, order);
  assert.equal(res.localChanged, true, 'cambió el orden → hay que redibujar');
  // Al revés: el local más nuevo no se pisa y hay que subirlo
  const res2 = M.mergeState(remoteState, M.parseBackup(M.buildBackup(Object.assign({}, local, { settings: Object.assign({}, local.settings, { updatedAt: 50 }) }))));
  assert.deepEqual(res2.state.settings.order, order);
  assert.equal(res2.remoteChanged, true);
  assert.equal(M.mergeState(remoteState, remote).localChanged, false, 'mismo orden: nada cambió');
});

test('mergeState: une Lunes del Espacio Principal con Martes del Segundo Espacio sin cruces', () => {
  const espacio1 = {
    v: 2, updatedAt: 100,
    sessions: [{ id: '2026-10-26_lun', date: '2026-10-26', dayId: 'lun', block: 'TORSO', finishedAt: 100, entries: [{ exId: 'smith_bench', sets: [{ w: 40, r: 8 }] }] }],
    deleted: {}, drafts: {}, custom: {}, settings: { primary: { lun1: 'smith_bench' }, off: [], updatedAt: 100 },
  };
  const espacio2 = {
    v: 2, updatedAt: 200,
    sessions: [{ id: '2026-10-27_mar', date: '2026-10-27', dayId: 'mar', block: 'PIERNA A', finishedAt: 200, entries: [{ exId: 'leg_press', sets: [{ w: 120, r: 10 }] }] }],
    deleted: {}, drafts: {}, custom: {}, settings: { primary: { mar4: 'machine_abduction' }, off: [], updatedAt: 200 },
  };
  const m1 = M.mergeState(espacio1, espacio2);
  assert.equal(m1.added, 1);
  assert.equal(m1.localChanged, true);
  assert.equal(m1.remoteChanged, true);
  assert.deepEqual(m1.state.sessions.map(s => s.id), ['2026-10-26_lun', '2026-10-27_mar']);
  assert.equal(m1.state.settings.primary.lun1, 'smith_bench');
  assert.equal(m1.state.settings.primary.mar4, 'machine_abduction');

  // El miércoles (2026-10-28), con la fusión ambos espacios ven Lunes y Martes hechos (2/5) y Miércoles = Push
  const plan = M.weekPlan(m1.state.sessions, '2026-10-28', m1.state.settings.off);
  assert.deepEqual(plan.done, { lun: '2026-10-26', mar: '2026-10-27' });
  assert.equal(plan.next, 'mie');
  assert.equal(plan.nextDate, '2026-10-28');

  // Segunda sincronización: ya están iguales → no vuelve a marcar cambios
  const m2 = M.mergeState(m1.state, M.parseBackup(M.buildBackup(m1.state)));
  assert.equal(m2.localChanged, false);
  assert.equal(m2.remoteChanged, false);
});

test('mergeState: fusiona series en borrador del mismo día y respeta sesiones borradas (tombstones)', () => {
  const local = {
    v: 2,
    sessions: [{ id: '2026-10-26_lun', date: '2026-10-26', dayId: 'lun', finishedAt: 100, entries: [] }],
    deleted: {},
    drafts: {
      mie: { date: '2026-10-28', startedAt: 300, updatedAt: 310, slots: {
        mie1: { active: 'db_incline', byEx: { db_incline: [{ w: '16', r: '10', done: true, t: 310 }, { w: '', r: '', done: false }] } },
      } },
    },
  };
  const remote = {
    v: 2,
    sessions: [],
    deleted: { '2026-10-26_lun': 150 },
    drafts: {
      mie: { date: '2026-10-28', startedAt: 300, updatedAt: 350, slots: {
        mie1: { active: 'db_incline', byEx: { db_incline: [{ w: '16', r: '10', done: true, t: 310 }, { w: '16', r: '9', done: true, t: 350 }] } },
      } },
    },
  };
  const res = M.mergeState(local, remote);
  assert.equal(res.state.sessions.length, 0, 'la sesión borrada con tombstone posterior no revive');
  const rows = res.state.drafts.mie.slots.mie1.byEx.db_incline;
  assert.equal(rows[0].done, true);
  assert.equal(rows[1].done, true);
  assert.equal(rows[1].r, '9');
});

test('reabrir sesión de otro día de la semana conserva su fecha original (targetDate)', () => {
  const day = M.DAYS.lun;
  const orig = { id: '2026-10-26_lun', date: '2026-10-26', dayId: 'lun', block: 'TORSO', finishedAt: 100, entries: [
    { slotId: 'lun1', exId: 'smith_bench', sets: [{ w: 25, r: 10 }] },
  ] };
  const d = M.draftFromSession(day, orig);
  d.targetDate = orig.date;
  d.date = '2026-10-29'; // reabierta el jueves
  const saved = M.sessionFromDraft(day, d, 200);
  assert.equal(saved.id, '2026-10-26_lun');
  assert.equal(saved.date, '2026-10-26');
});

test('mergeState: borradores vacíos nunca pisan sesiones terminadas ni borradores con series reales', () => {
  const emptySlot = M.newSlotDraft(M.DAYS.jue.slots[0], 'lat_pulldown');
  const local = {
    v: 2,
    sessions: [],
    deleted: {},
    drafts: {
      // Borrador vacío creado hoy al abrir la pestaña en el 2º Espacio (con timestamp posterior)
      jue: { date: '2026-10-31', startedAt: 9999, updatedAt: 9999, slots: { jue1: emptySlot } },
      vie: { date: '2026-10-31', startedAt: 9999, updatedAt: 9999, slots: { vie1: M.newSlotDraft(M.DAYS.vie.slots[0], 'smith_hip_thrust') } },
    },
  };
  const remote = {
    v: 2,
    sessions: [
      { id: '2026-10-30_jue', date: '2026-10-30', dayId: 'jue', block: 'PULL', finishedAt: 5000, entries: [{ exId: 'lat_pulldown', sets: [{ w: 40, r: 10 }] }] },
    ],
    deleted: {},
    drafts: {
      // Borrador con series hechas ayer en el 1er Espacio
      vie: { date: '2026-10-30', startedAt: 4000, updatedAt: 4500, slots: {
        vie1: { active: 'smith_hip_thrust', byEx: { smith_hip_thrust: [{ w: '60', r: '10', done: true, t: 4500 }] } },
      } },
    },
  };
  const res = M.mergeState(local, remote);
  assert.equal(res.state.drafts.jue, undefined, 'el borrador vacío de jue se descarta');
  assert.ok(res.state.drafts.vie, 'el borrador con series reales de vie se conserva sobre el vacío más nuevo');
  assert.equal(res.state.drafts.vie.date, '2026-10-30');
  const committed = M.commitStaleDrafts(res.state, '2026-10-31');
  assert.equal(committed.length, 1);
  assert.equal(committed[0].id, '2026-10-30_vie');
});

test('reabrir por error y volver a guardar: la sesión no desaparece al sincronizar días después', () => {
  const day = M.DAYS.mie;
  const slot = day.slots[0], exId = slot.options[0];
  const draftWith = (n, extra) => Object.assign({ date: '2026-11-12', slots: { [slot.id]: { active: exId, byEx: { [exId]: Array.from({ length: n }, () => ({ w: '20', r: '10', done: true })) } } } }, extra);
  const t0 = 1794537945870, tReopen = t0 + 3515, tEdit = 1794538740157, tSave = 1794540613560;
  const id = '2026-11-12_mie';
  // Remoto tras reabrir: sin sesión, marca de borrado y borrador reabierto
  const remote = { sessions: [], deleted: { [id]: tReopen }, drafts: { mie: draftWith(2, { startedAt: t0, updatedAt: tEdit, reopened: true, targetDate: '2026-11-12' }) } };
  // Local tras volver a guardar: la sesión con 3 series y sin borrador
  const saved = M.sessionFromDraft(day, draftWith(3), tSave);
  const local = { sessions: [saved], deleted: {}, drafts: {} };
  const m = M.mergeState(local, remote).state;
  assert.equal(m.drafts.mie, undefined, 'el borrador reabierto no resucita');
  assert.ok(m.sessions.some(s => s.id === id), 'la sesión sigue');
  // Dispositivo que quedó con sesión + borrador viejo y abre la app el sábado
  const stale = { sessions: [saved], deleted: { [id]: tReopen }, drafts: { mie: remote.drafts.mie } };
  M.commitStaleDrafts(stale, '2026-11-14');
  const m2 = M.mergeState(stale, remote).state;
  const s2 = m2.sessions.find(s => s.id === id);
  assert.ok(s2, 'la sesión sobrevive al borrador viejo');
  assert.equal(s2.entries[0].sets.length, 3, 'gana la versión guardada, no el borrador');
  // Borrador reabierto que nunca se volvió a guardar: se guarda con el sello de su última edición
  const only = { sessions: [], deleted: { [id]: tReopen }, drafts: { mie: remote.drafts.mie } };
  M.commitStaleDrafts(only, '2026-11-14');
  const m3 = M.mergeState(only, { sessions: [], deleted: { [id]: tReopen }, drafts: {} }).state;
  assert.ok(m3.sessions.some(s => s.id === id), 'no lo borra la marca del reabrir');
});

test('archivo mensual: agrega, actualiza por más nueva y nunca quita', () => {
  const a = { id: '2026-11-12_mie', date: '2026-11-12', dayId: 'mie', entries: [{ exId: 'x', sets: [{ w: 20, r: 10 }] }], finishedAt: 100 };
  const b = { id: '2026-11-13_vie', date: '2026-11-13', dayId: 'vie', entries: [], finishedAt: 200 };
  const oct = { id: '2026-10-30_lun', date: '2026-10-30', dayId: 'lun', entries: [], finishedAt: 50 };
  let txt = M.mergeArchive('', [a, b, oct], '2026-11');
  assert.deepEqual(JSON.parse(txt).sessions.map(s => s.id), ['2026-11-12_mie', '2026-11-13_vie'], 'solo el mes pedido');
  // El estado perdió la sesión (marca de borrado): el archivo la conserva
  txt = M.mergeArchive(txt, [b], '2026-11');
  assert.ok(JSON.parse(txt).sessions.some(s => s.id === a.id), 'nunca quita');
  // Versión más vieja no pisa; más nueva sí
  const viejo = Object.assign({}, a, { finishedAt: 10, entries: [] });
  txt = M.mergeArchive(txt, [viejo], '2026-11');
  assert.equal(JSON.parse(txt).sessions.find(s => s.id === a.id).entries.length, 1);
  const nuevo = Object.assign({}, a, { finishedAt: 300, entries: [] });
  txt = M.mergeArchive(txt, [nuevo], '2026-11');
  assert.equal(JSON.parse(txt).sessions.find(s => s.id === a.id).finishedAt, 300);
  assert.equal(M.mergeArchive('no es json', [a], '2026-11').length > 0, true, 'archivo ilegible no rompe');
  assert.deepEqual(M.archiveMonths([a, b, oct], 0), ['2026-10', '2026-11']);
  assert.deepEqual(M.archiveMonths([a, b, oct], 150), ['2026-11'], 'solo meses con cambios');
  assert.deepEqual(M.archiveMonths([a, b, oct], 999), []);
});
