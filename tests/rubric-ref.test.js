'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'rubric-ref.js'), 'utf8');
const context = { globalThis: null };
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'rubric-ref.js' });
const rubricRefs = context.gsaRubricRefs;

function fixtureItems(ids) {
  return ids.map((id, position) => ({
    id,
    position,
    weight: '0.5',
    description: `Item ${position + 1}`,
  }));
}

test('buildIndex uses rubric order and keeps the tenth item as r10 / UI 0', () => {
  const ordered = fixtureItems([101, 203, 307, 401, 509, 601, 701, 809, 907, 1009]);
  const items = [ordered[9], ordered[2], ordered[4], ordered[0], ordered[7],
    ordered[5], ordered[1], ordered[8], ordered[3], ordered[6]];
  const index = rubricRefs.buildIndex(items);

  assert.deepEqual(Array.from(index.items, item => item.ref), [
    'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10',
  ]);
  assert.equal(index.items[4].id, 509);
  assert.equal(index.items[4].ref, 'r5');
  assert.equal(index.items[9].id, 1009);
  assert.equal(index.items[9].ui_label, '0');
  assert.deepEqual(JSON.parse(index.signature).entries.map(item => item.id), [101, 203, 307, 401, 509, 601, 701, 809, 907, 1009]);
});

test('buildIndex assigns refs beyond Gradescope visible labels', () => {
  const index = rubricRefs.buildIndex(fixtureItems([
    101, 203, 307, 401, 509, 601, 701, 809, 907, 1009, 1103, 1201,
  ]));

  assert.equal(index.items[9].ref, 'r10');
  assert.equal(index.items[9].ui_label, '0');
  assert.equal(index.items[10].ref, 'r11');
  assert.equal(index.items[10].ui_label, null);
  assert.equal(index.items[11].ref, 'r12');
});

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test('resolveRubricStates orders states by rubric and returns real IDs', () => {
  const index = rubricRefs.buildIndex(fixtureItems([101, 203, 307, 401, 509])).items;
  const resolved = rubricRefs.resolveRubricStates(
    { r5: 'ON', r2: 'OFF', r1: 'ON', r4: 'OFF', r3: 'OFF' },
    index,
  );
  assert.deepEqual(Object.keys(resolved.rubric), ['r1', 'r2', 'r3', 'r4', 'r5']);
  assert.deepEqual(Array.from(resolved.applied_ids), [101, 509]);
});

test('resolveRubricStates rejects missing, unknown, and non-ON/OFF refs', () => {
  const index = rubricRefs.buildIndex(fixtureItems([101, 203, 307])).items;
  assert.throws(() => rubricRefs.resolveRubricStates({ r1: 'ON', r3: 'OFF' }, index), /Missing rubric refs: r2/);
  assert.throws(() => rubricRefs.resolveRubricStates({ r1: 'ON', r2: 'OFF', r3: 'OFF', r4: 'ON' }, index), /Unknown rubric refs: r4/);
  assert.throws(() => rubricRefs.resolveRubricStates({ r1: 'ON', r2: 'yes', r3: 'OFF' }, index), /need ON or OFF: r2/);
});

test('statesFromAppliedIds converts current page state to model rubric states', () => {
  const index = rubricRefs.buildIndex(fixtureItems([101, 203, 307, 401])).items;
  assert.deepEqual(plain(rubricRefs.statesFromAppliedIds([401, 101], index)), {
    r1: 'ON', r2: 'OFF', r3: 'OFF', r4: 'ON',
  });
});

test('mixed rubric positions are scoped to their parent and match page controls', () => {
  const items = [
    { id: 11, group_id: 9, position: 0, weight: '4', description: 'Correct matrix' },
    { id: 21, group_id: null, position: 1, weight: '1', description: 'Rows' },
    { id: 12, group_id: 9, position: 1, weight: '2', description: 'Partial matrix' },
    { id: 22, group_id: null, position: 2, weight: '1', description: 'Columns' },
  ];
  const group = { id: 9, position: 0, description: 'Matrix', mutually_exclusive: false };
  const index = rubricRefs.buildIndex(items, [group], { weight: 6, scoring_type: 'positive' });
  assert.deepEqual(Array.from(index.items, item => [item.id, item.ref, item.ui_label]), [
    [11, 'r1.1', '1·Q'], [12, 'r1.2', '1·W'], [21, 'r2', '2'], [22, 'r3', '3'],
  ]);
  assert.deepEqual(Array.from(rubricRefs.resolveRubricStates(
    { 'r1.1': 'OFF', 'r1.2': 'ON', r2: 'ON', r3: 'OFF' }, index.items,
  ).applied_ids), [12, 21]);
  assert.notEqual(index.signature, rubricRefs.buildIndex(items, [{ ...group, mutually_exclusive: true }], { weight: 6, scoring_type: 'positive' }).signature);
  assert.notEqual(index.signature, rubricRefs.buildIndex(items.map(item => item.id === 12 ? { ...item, weight: 3 } : item), [group], { weight: 6, scoring_type: 'positive' }).signature);
  assert.throws(() => rubricRefs.buildIndex(items, []), /unknown group/);
});
