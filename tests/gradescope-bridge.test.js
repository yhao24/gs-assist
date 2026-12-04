'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { webcrypto } = require('node:crypto');

// The bridge and client run unchanged; this fixture replaces Gradescope's store and HTTP transport.
function harness({ failSave = false, main = true, beforeConfirm = async () => {} } = {}) {
  let state = {
    questionId: 1, submissionId: 2, navigationInProgress: false, pendingResponsesCount: 0,
    questions: { 1: { id: 1, weight: '6', scoringType: 'positive', ceiling: true, floor: true } },
    rubricItems: { 11: { id: 11, groupId: 9, position: 0, weight: '4', description: 'Matrix' }, 12: { id: 12, groupId: null, position: 1, weight: '1', description: 'Rows' } },
    rubricItemGroups: { 9: { id: 9, questionId: 1, position: 0, description: 'Matrix group', mutuallyExclusive: false } },
    rubricItemEvaluations: {}, evaluation: { points: null, comments: null }, urls: { submission: '/submission' },
  };
  const listeners = new Set(), actions = [], requests = [];
  let serverItem = null;
  const notify = () => { for (const listener of listeners) listener(); };
  const store = {
    getState: () => state,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    dispatch(action) {
      actions.push(action);
      if (action.type === 'FETCH_SUBMISSION') {
        queueMicrotask(() => {
          if (serverItem) state.rubricItems = { ...state.rubricItems, 11: serverItem };
          state.evaluation = { ...state.evaluation };
          notify();
        });
        return;
      }
      if (action.type === 'TOGGLE_RUBRIC_ITEM') {
        const id = action.payload;
        state.rubricItemEvaluations[id] = { rubricItemId: id, present: !state.rubricItemEvaluations[id]?.present };
      } else if (action.type === 'UPDATE_EVALUATION') state.evaluation = { ...state.evaluation, ...action.payload };
      else throw new Error('Unexpected native action');
      state.pendingResponsesCount += 1;
      notify();
      queueMicrotask(() => {
        state.pendingResponsesCount -= 1;
        if (failSave) state.ajaxErrorModal = true;
        notify();
      });
    },
  };
  class SubmissionGrader { constructor() { this.store = store; } }
  const host = { _reactRootContainer: { _internalRoot: { current: { stateNode: new SubmissionGrader(), child: null, sibling: null } } } };
  const document = new EventTarget();
  document.querySelector = selector => selector === '[data-react-class="SubmissionGrader"]' ? host : null;
  let blurred = false;
  document.activeElement = { id: 'pointAdjustment', blur() { blurred = true; document.activeElement = null; } };
  const scope = {
    document, window: { ReactComponentRegistry: { SubmissionGrader } },
    location: { pathname: '/courses/3/questions/1/submissions/2/grade' },
    crypto: webcrypto, CustomEvent, queueMicrotask, console: { error() {} },
    fetch: async url => {
      requests.push(url);
      await beforeConfirm();
      return { ok: true, json: async () => ({ submission: { id: 2 }, evaluation: state.evaluation,
        question: { id: 1, weight: '6', scoring_type: 'positive', ceiling: true, floor: true },
        rubric_items: Object.values(state.rubricItems).map(i => ({ ...i, group_id: i.groupId })),
        rubric_item_groups: Object.values(state.rubricItemGroups).map(g => ({ ...g, mutually_exclusive: g.mutuallyExclusive })),
        rubric_item_evaluations: Object.values(state.rubricItemEvaluations).map(e => ({ rubric_item_id: e.rubricItemId, present: e.present })) }) };
    },
  };
  for (const file of ['rubric-ref.js', 'grade-contract.js', ...(main ? ['gradescope-main.js'] : []), 'gradescope-client.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), scope);
  }
  return { scope, store, actions, requests, blurred: () => blurred, setServerItem: item => { serverItem = item; } };
}

test('the actual client/MAIN bridge reads grouped criteria with no rubric controls mounted', async () => {
  const h = harness();
  const snapshot = await h.scope.gsaGradescope.readSnapshot();
  assert.deepEqual(Array.from(snapshot.rubric.items, i => i.ref), ['r1.1', 'r2']);
  assert.equal(snapshot.rubric.items[0].ui_label, '1·Q');
});

test('native actions finish before the bridge confirms and returns the saved grade', async () => {
  const h = harness();
  const snapshot = await h.scope.gsaGradescope.readSnapshot();
  const saved = await h.scope.gsaGradescope.applyGrade({ navKey: snapshot.navKey, rubricSignature: snapshot.rubric.signature,
    decision: { applied_ids: [11], point_adjustment: 0.5, comment: 'Test comment' }, writeComment: true });
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), { applied_ids: [11], point_adjustment: 0.5, comment: 'Test comment' });
  assert.deepEqual(h.actions.map(a => a.type), ['TOGGLE_RUBRIC_ITEM', 'UPDATE_EVALUATION']);
  assert.deepEqual(h.requests, ['/submission']);
  assert.ok(h.blurred());
});

test('native save errors reject the request and never report persisted success', async () => {
  const h = harness({ failSave: true });
  const snapshot = await h.scope.gsaGradescope.readSnapshot();
  await assert.rejects(h.scope.gsaGradescope.applyGrade({ navKey: snapshot.navKey, rubricSignature: snapshot.rubric.signature,
    decision: { applied_ids: [11], point_adjustment: null, comment: '' }, writeComment: false }), /could not save grading/);
  assert.equal(h.requests.length, 0);
});

test('navigation during server confirmation cannot return success for the new submission', async () => {
  const h = harness({ beforeConfirm: async () => { h.scope.location.pathname = '/courses/3/questions/1/submissions/4/grade'; } });
  const snapshot = await h.scope.gsaGradescope.readSnapshot();
  await assert.rejects(h.scope.gsaGradescope.applyGrade({ navKey: snapshot.navKey, rubricSignature: snapshot.rubric.signature,
    decision: { applied_ids: [11], point_adjustment: null, comment: '' }, writeComment: false }), /Submission changed/);
  assert.equal(h.requests.length, 1);
});

test('a rubric revision returned by server confirmation cannot report the old decision as complete', async () => {
  const h = harness({ beforeConfirm: async () => { h.store.getState().rubricItems[11].description = 'Revised during save'; } });
  const snapshot = await h.scope.gsaGradescope.readSnapshot();
  await assert.rejects(h.scope.gsaGradescope.applyGrade({ navKey: snapshot.navKey, rubricSignature: snapshot.rubric.signature,
    decision: { applied_ids: [11], point_adjustment: null, comment: '' }, writeComment: false }), /Rubric changed/);
  assert.equal(h.requests.length, 1);
});

test('a changed server rubric refreshes through the native fetch action before context creation', async () => {
  const h = harness();
  const changed = { ...h.store.getState().rubricItems[11], description: 'Revised matrix' };
  h.setServerItem(changed);
  const old = await h.scope.gsaGradescope.readSnapshot();
  const expected = h.scope.gsaRubricRefs.buildIndex([{ ...changed, group_id: 9 }, { id: 12, group_id: null, position: 1, weight: '1', description: 'Rows' }],
    [{ id: 9, position: 0, description: 'Matrix group', mutually_exclusive: false }], old.question).signature;
  const fresh = await h.scope.gsaGradescope.readSnapshot({ rubricSignature: expected });
  assert.equal(fresh.rubric.signature, expected);
  assert.deepEqual(h.actions.map(a => a.type), ['FETCH_SUBMISSION']);
});

test('stale rubric signatures and an absent MAIN bridge fail explicitly', async () => {
  const h = harness();
  const snapshot = await h.scope.gsaGradescope.readSnapshot();
  await assert.rejects(h.scope.gsaGradescope.applyGrade({ navKey: snapshot.navKey, rubricSignature: 'old', decision: { applied_ids: [] } }), /Rubric changed/);
  assert.equal(h.actions.length, 0);
  await assert.rejects(harness({ main: false }).scope.gsaGradescope.readSnapshot(), /bridge is unavailable/);
});
