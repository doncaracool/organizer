import test from 'node:test';
import assert from 'node:assert/strict';
import { MOMENTS, validate, suppsFor, groupByMoment } from '../js/modules/supplements/logic.js';
import { editVersion, endVersion, currentVersions } from '../js/core/versions.js';

const s = (o = {}) => ({ id: 's1', taskId: 't1', order: 1, name: 'Integratore A', dose: '', moment: 'colazione', active: true, validFrom: '2026-11-01', validTo: null, ...o });

test('momenti nell\'ordine richiesto', () => assert.deepEqual(MOMENTS.map(m => m[0]), ['colazione', 'merenda', 'pranzo', 'spuntino', 'cena']));
test('validazione', () => {
  assert.deepEqual(validate(s()), []);
  assert.equal(validate(s({ name: '', moment: 'notte' })).length, 2);
});
test('suppsFor: validità, sospensione e ordine per momento', () => {
  const list = [s({ id: 'a', moment: 'cena' }), s({ id: 'b', order: 2 }), s({ id: 'c', order: 1 }),
    s({ id: 'd', active: false }), s({ id: 'e', validFrom: '2026-12-01' }), s({ id: 'f', validTo: '2026-11-05' })];
  assert.deepEqual(suppsFor(list, '2026-11-10').map(i => i.id), ['c', 'b', 'a']);
  assert.ok(suppsFor(list, '2026-11-03').some(i => i.id === 'f'));
});
test('groupByMoment salta i momenti vuoti', () => {
  const g = groupByMoment([s({ moment: 'pranzo' }), s({ id: 'x', moment: 'cena' })]);
  assert.deepEqual(g.map(x => x.label), ['Pranzo', 'Cena']);
});
test('modifica da oggi: lo storico resta com\'era', () => {
  const r = editVersion(s(), s({ id: 'n', moment: 'cena' }), '2026-11-10');
  assert.equal(r.put[0].validTo, '2026-11-09');
  assert.equal(suppsFor(r.put, '2026-11-09')[0].moment, 'colazione');
  assert.equal(suppsFor(r.put, '2026-11-10')[0].moment, 'cena');
});
test('eliminazione e versioni correnti', () => {
  assert.equal(endVersion(s(), '2026-11-10').put[0].validTo, '2026-11-09');
  assert.deepEqual(endVersion(s({ validFrom: '2026-11-10' }), '2026-11-10'), { del: ['s1'] });
  assert.equal(currentVersions([s(), s({ id: 'o', validTo: '2026-11-02' })]).length, 1);
});
