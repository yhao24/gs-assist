'use strict';

(function () {
const REQUEST = 'gsa:gradescope:request';
const RESPONSE = 'gsa:gradescope:response';
const { normalizePoints } = gsaGradeContract;

function getStore() {
  const host = document.querySelector('[data-react-class="SubmissionGrader"]');
  const component = window.ReactComponentRegistry?.SubmissionGrader;
  const fiber = host?._reactRootContainer?._internalRoot?.current;
  if (!fiber || !component) throw new Error('Gradescope SubmissionGrader is not mounted.');
  function find(node) {
    if (!node) return null;
    if (node.stateNode instanceof component) return node.stateNode.store;
    return find(node.child) || find(node.sibling);
  }
  const store = find(fiber);
  if (!store?.getState || !store?.dispatch) throw new Error('Gradescope grading store is unavailable.');
  return store;
}

function identity(state) { return `${state.questionId}:${state.submissionId}`; }

function assertPage(state, navKey) {
  const match = location.pathname.match(/\/questions\/(\d+)\/submissions\/(\d+)\/grade/);
  if (state.navigationInProgress || !match || `${match[1]}:${match[2]}` !== navKey || identity(state) !== navKey) {
    throw new Error('Submission changed. Grade the current submission again.');
  }
}

function gradeFromState(state) {
  return {
    applied_ids: Object.values(state.rubricItemEvaluations).filter(item => item.present).map(item => Number(item.rubricItemId)),
    point_adjustment: normalizePoints(state.evaluation.points),
    comment: state.evaluation.comments ?? '',
  };
}

function snapshotFromStore(store) {
  const state = store.getState();
  const navKey = identity(state);
  assertPage(state, navKey);
  const q = state.questions[state.questionId];
  const question = { id: q.id, title: q.title, weight: q.weight, scoring_type: q.scoringType, ceiling: q.ceiling, floor: q.floor };
  const rubric = gsaRubricRefs.buildIndex(
    Object.values(state.rubricItems).map(item => ({ ...item, group_id: item.groupId })),
    Object.values(state.rubricItemGroups).map(group => ({ ...group, mutually_exclusive: group.mutuallyExclusive })),
    question,
  );
  return { navKey, question, rubric, grade: gradeFromState(state) };
}

async function readSnapshot({ rubricSignature } = {}) {
  const store = getStore();
  const snapshot = snapshotFromStore(store);
  if (rubricSignature != null && snapshot.rubric.signature !== rubricSignature) {
    const previousEvaluation = store.getState().evaluation;
    await new Promise((resolve, reject) => {
      let unsubscribe;
      const check = () => queueMicrotask(() => {
        try {
          const state = store.getState();
          assertPage(state, snapshot.navKey);
          assertSaveHealthy(state);
          if (state.evaluation !== previousEvaluation && state.pendingResponsesCount === 0) { unsubscribe(); resolve(); }
        } catch (err) { unsubscribe(); reject(err); }
      });
      unsubscribe = store.subscribe(check);
      store.dispatch({ type: 'FETCH_SUBMISSION' });
      check();
    });
  }
  return snapshotFromStore(store);
}

function assertSaveHealthy(state) {
  for (const key of ['ajaxErrorModal', 'rubricItemDeletedModal', 'selectOneConstraintViolatedModal', 'rubricUpdateWasNotSavedModal']) {
    if (state[key]) throw new Error(`Gradescope could not save grading (${key}). Review the Gradescope message.`);
  }
}

function waitForSave(store, navKey) {
  return new Promise((resolve, reject) => {
    let unsubscribe;
    function check() {
      queueMicrotask(() => {
        try {
          const state = store.getState();
          assertPage(state, navKey);
          assertSaveHealthy(state);
          if (state.pendingResponsesCount === 0) { unsubscribe(); resolve(); }
        } catch (err) { unsubscribe(); reject(err); }
      });
    }
    unsubscribe = store.subscribe(check);
    check();
  });
}

async function applyGrade({ navKey, rubricSignature, decision, writeComment }) {
  const store = getStore();
  const snapshot = snapshotFromStore(store);
  assertPage(store.getState(), navKey);
  assertSaveHealthy(store.getState());
  if (snapshot.rubric.signature !== rubricSignature) throw new Error('Rubric changed. Grade this submission again.');
  if (!Array.isArray(decision.applied_ids)) throw new Error('applied_ids missing');
  const want = new Set(decision.applied_ids.map(Number));
  const known = new Set(snapshot.rubric.items.map(item => item.id));
  for (const id of want) if (!known.has(id)) throw new Error(`Unknown rubric item id: ${id}`);
  if (decision.point_adjustment != null && !Number.isFinite(Number(decision.point_adjustment))) throw new Error('Point adjustment is not a number');

  const current = new Set(snapshot.grade.applied_ids);
  for (const id of current) if (!want.has(id)) store.dispatch({ type: 'TOGGLE_RUBRIC_ITEM', payload: id });
  for (const id of want) {
    if (!gradeFromState(store.getState()).applied_ids.includes(id)) store.dispatch({ type: 'TOGGLE_RUBRIC_ITEM', payload: id });
  }
  const evaluation = {};
  const points = normalizePoints(decision.point_adjustment);
  if (snapshot.grade.point_adjustment !== points) {
    if (document.activeElement?.id === 'pointAdjustment') document.activeElement.blur();
    evaluation.points = points == null ? '' : String(points);
  }
  if (writeComment && snapshot.grade.comment !== decision.comment) evaluation.comments = decision.comment;
  if (Object.keys(evaluation).length) store.dispatch({ type: 'UPDATE_EVALUATION', payload: evaluation });
  await waitForSave(store, navKey);
  assertPage(store.getState(), navKey);
  if (snapshotFromStore(store).rubric.signature !== rubricSignature) throw new Error('Rubric changed. Grade this submission again.');
  const response = await fetch(store.getState().urls.submission, {
    credentials: 'same-origin', cache: 'no-store',
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
  });
  if (!response.ok) throw new Error(`Confirm saved grading failed: ${response.status}`);
  const saved = await response.json();
  assertPage(store.getState(), navKey);
  assertSaveHealthy(store.getState());
  if (Number(saved.submission.id) !== Number(navKey.split(':')[1])) throw new Error('Saved submission identity does not match');
  if (gsaRubricRefs.buildIndex(saved.rubric_items, saved.rubric_item_groups, saved.question).signature !== rubricSignature) {
    throw new Error('Rubric changed. Grade this submission again.');
  }
  return {
    applied_ids: saved.rubric_item_evaluations.filter(item => item.present).map(item => Number(item.rubric_item_id)),
    point_adjustment: normalizePoints(saved.evaluation.points),
    comment: saved.evaluation.comments ?? '',
  };
}

document.addEventListener(REQUEST, event => {
  event.preventDefault();
  let request;
  try { request = JSON.parse(event.detail); }
  catch (err) { console.error('[GS Assist] Invalid grading bridge request', err); return; }
  const methods = { readSnapshot, applyGrade };
  Promise.resolve().then(() => {
    if (!Object.hasOwn(methods, request.method)) throw new Error(`Unknown grading bridge method: ${request.method}`);
    return request.method === 'readSnapshot' ? readSnapshot(request.args) : applyGrade(request.args);
  }).then(result => respond({ id: request.id, result }), err => {
    console.error('[GS Assist] Grading bridge', request.method, err);
    respond({ id: request.id, error: err.message });
  });
});

function respond(data) { document.dispatchEvent(new CustomEvent(RESPONSE, { detail: JSON.stringify(data) })); }
})();
