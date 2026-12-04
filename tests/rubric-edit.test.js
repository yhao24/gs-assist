'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const scope = { console: { error() {} } };
for (const file of ['rubric-ref.js', 'rubric-edit.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), scope);
const edit = scope.gsaRubricEdit;
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(grouped = true) {
  const state = {
    items: grouped ? [
      { id: 11, group_id: 9, position: 0, weight: '4', description: 'Correct matrix' },
      { id: 12, group_id: 9, position: 1, weight: '2', description: 'Partial matrix' },
      { id: 21, group_id: null, position: 1, weight: '1', description: 'Rows' },
    ] : [{ id: 21, group_id: null, position: 0, weight: '6', description: 'Correct' }],
    groups: grouped ? [{ id: 9, position: 0, description: 'Matrix', mutually_exclusive: false }] : [],
    settings: { scoring: 'positive', ceiling: true, floor: true }, nextId: 100,
    evaluations: new Set(grouped ? [11, 12] : [21]), calls: [],
  };
  const urls = { rubric_item: '/items', rubric_item_groups: '/groups', create_group_with_items: '/new-group', update_rubric_entries: '/order', save_grading_options: '/settings' };
  function page() {
    return { courseId: 1, assignmentId: 2, assignmentTitle: 'Sandbox', gradescopeUrl: 'https://example.test', leaves: [{
      id: 3, outline_key: 'Q1', title: 'Matrix', points: 6, settings: { ...state.settings }, urls,
      entries: scope.gsaRubricRefs.buildIndex(state.items, state.groups).entries,
    }] };
  }
  async function api(url, method, body) {
    state.calls.push({ url, method, body });
    if (url === '/new-group') {
      const group = { id: state.nextId++, position: state.groups.length, ...body.rubric_item_group };
      state.groups.push(group);
      return { rubric_item_group: group, rubric_items: [] };
    }
    if (url === '/items' && method === 'POST') {
      const item = { id: state.nextId++, position: state.items.length, ...body.rubric_item };
      state.items.push(item);
      return item;
    }
    if (url === '/order') {
      for (const [id, patch] of Object.entries(body.rubric_items)) Object.assign(state.items.find(i => i.id === Number(id)), patch);
      for (const [id, patch] of Object.entries(body.rubric_item_groups)) Object.assign(state.groups.find(i => i.id === Number(id)), patch);
      return null;
    }
    if (url === '/settings') {
      state.settings = { scoring: body.question.scoring_type, ceiling: body.question.ceiling === '1', floor: body.question.floor === '1' };
      return null;
    }
    const match = url.match(/^\/(items|groups)\/(\d+)$/);
    if (!match) throw new Error('Unexpected API operation');
    const collection = match[1] === 'items' ? state.items : state.groups;
    const id = Number(match[2]);
    if (method === 'PUT') Object.assign(collection.find(node => node.id === id), body);
    else if (method === 'DELETE') {
      if (match[1] === 'items') {
        state.items = state.items.filter(i => i.id !== id);
        state.evaluations.delete(id);
      } else {
        for (const item of state.items.filter(i => i.group_id === id)) state.evaluations.delete(item.id);
        state.items = state.items.filter(i => i.group_id !== id);
        state.groups = state.groups.filter(g => g.id !== id);
      }
    }
    return null;
  }
  return { state, page, api };
}

test('exported v2 YAML round-trips through the actual parser to a no-op plan', () => {
  const f = fixture();
  const doc = edit.parseYaml(edit.dumpYaml(edit.exportDoc(f.page())));
  assert.equal(doc.schema_version, 2);
  assert.equal(doc.questions[0].entries[0].items[0].id, 11);
  assert.equal(edit.planDoc(f.page(), doc)[0].ops.length, 0);
});

test('changing an existing child uses PUT and preserves its grading association', async () => {
  const f = fixture();
  const doc = plain(edit.exportDoc(f.page()));
  doc.questions[0].entries[0].items[0].description = 'Revised criterion';
  const plans = edit.planDoc(f.page(), doc);
  await edit.applyPlans(plans, f.api, async () => f.page(), () => {});
  assert.deepEqual(f.state.calls.map(c => [c.method, c.url]), [['PUT', '/items/11']]);
  assert.ok(f.state.evaluations.has(11));
});

test('moving a retained child precedes deleting its old group and preserves its ID', async () => {
  const f = fixture();
  const doc = plain(edit.exportDoc(f.page()));
  const [group, row] = doc.questions[0].entries;
  doc.questions[0].entries = [{ type: 'item', ...group.items[0] }, row];
  await edit.applyPlans(edit.planDoc(f.page(), doc), f.api, async () => f.page(), () => {});
  assert.equal(f.state.calls[0].url, '/items/11');
  assert.equal(f.state.calls[1].url, '/groups/9');
  assert.ok(f.state.evaluations.has(11));
  assert.ok(!f.state.evaluations.has(12));
  assert.deepEqual(f.state.items.map(i => i.id).sort(), [11, 21]);
});

test('a new group accepts existing and new children with verified server IDs and final ordering', async () => {
  const f = fixture(false);
  const doc = plain(edit.exportDoc(f.page()));
  doc.questions[0].entries = [{ type: 'group', description: 'New group', mutually_exclusive: true, items: [
    { id: 21, description: 'Correct', weight: 6 }, { description: 'Partial', weight: 3 },
  ] }];
  await edit.applyPlans(edit.planDoc(f.page(), doc), f.api, async () => f.page(), () => {});
  const group = f.page().leaves[0].entries[0];
  assert.equal(group.id, 100);
  assert.deepEqual(Array.from(group.items, i => i.id), [21, 101]);
  assert.ok(f.state.evaluations.has(21));
  assert.equal(f.state.calls.at(-1).url, '/order');
});

test('v1 flat imports keep no-op/replace behavior and refuse grouped targets', () => {
  const f = fixture(false);
  const doc = { schema_version: 1, questions: [{ id: 3, settings: f.state.settings, items: [{ description: 'Correct', weight: 6 }] }] };
  assert.equal(edit.planDoc(f.page(), doc)[0].ops.length, 0);
  doc.questions[0].items[0].id = 21;
  doc.questions[0].items[0].weight = 5;
  assert.deepEqual(Array.from(edit.planDoc(f.page(), doc)[0].ops, op => op.kind), ['create-item', 'delete-item', 'order']);
  assert.throws(() => edit.planDoc(fixture().page(), doc), /v1 omits group data/);
});

test('missing lists and unknown/duplicate IDs fail before operations are executed', () => {
  const f = fixture();
  const doc = plain(edit.exportDoc(f.page()));
  const missing = plain(doc); delete missing.questions[0].entries;
  assert.throws(() => edit.planDoc(f.page(), missing), /entries must be a list/);
  const duplicate = plain(doc); duplicate.questions[0].entries.push({ type: 'item', id: 11, description: 'Duplicate', weight: 1 });
  assert.throws(() => edit.planDoc(f.page(), duplicate), /duplicate item id/);
  doc.questions[0].entries[0].items[0].id = 999;
  assert.throws(() => edit.planDoc(f.page(), doc), /unknown item id/);
  assert.equal(f.state.calls.length, 0);
});

test('write failure reports completed and failed operations and stops the executor', async () => {
  const f = fixture(false);
  const doc = plain(edit.exportDoc(f.page()));
  doc.questions[0].entries = [{ type: 'item', description: 'Replacement', weight: 5 }];
  const api = async (...args) => { if (args[1] === 'DELETE') throw new Error('Network failure'); return f.api(...args); };
  await assert.rejects(edit.applyPlans(edit.planDoc(f.page(), doc), api, async () => f.page(), () => {}), /Completed 1 operation\(s\).*Failed: Q1: delete item/s);
  assert.equal(f.state.calls.length, 1);
});
