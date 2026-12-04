'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'grade-contract.js'), 'utf8');
const context = { globalThis: null };
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'grade-contract.js' });
const contract = context.gsaGradeContract;

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test('grade schema requires an ON/OFF state for every leaf ref', () => {
  const schema = plain(contract.gradeDecisionSchema(['r1.1', 'r1.2', 'r2']));
  assert.deepEqual(schema.required, ['rubric', 'point_adjustment', 'grading_reason', 'comment']);
  assert.deepEqual(schema.properties.rubric.required, ['r1.1', 'r1.2', 'r2']);
  assert.equal(schema.properties.rubric.additionalProperties, false);
  assert.deepEqual(schema.properties.rubric.properties['r1.2'], { type: 'string', enum: ['ON', 'OFF'] });
  const discussion = plain(contract.discussionSchema(['r1']));
  assert.deepEqual(discussion.properties.grade.anyOf[1].properties.rubric.required, ['r1']);
  assert.throws(() => contract.gradeDecisionSchema([]), /non-empty/);
  assert.throws(() => contract.gradeDecisionSchema(['r1', 'r1']), /duplicate/);
});

test('validateGradeDecision accepts comment and rejects missing fields or bad states', () => {
  const ok = contract.validateGradeDecision({
    rubric: { r1: 'ON', r2: 'OFF' },
    point_adjustment: null,
    grading_reason: 'r2: Missing simplification',
    comment: 'Simplify your final answer.',
  });
  assert.equal(ok.comment, 'Simplify your final answer.');
  assert.throws(
    () => contract.validateGradeDecision({
      rubric: { r1: 'ON' },
      point_adjustment: null,
      grading_reason: '',
    }),
    /missing comment/,
  );
  assert.throws(
    () => contract.validateGradeDecision({
      rubric: { r1: 'yes' },
      point_adjustment: null,
      grading_reason: '',
      comment: '',
    }),
    /r1 must be ON or OFF/,
  );
});

test('canonicalDecisionJson is stable across key insertion order', () => {
  const a = contract.canonicalDecisionJson({
    grading_reason: 'r1: omitted',
    comment: 'Show the omitted step.',
    rubric: { r1: 'ON', r2: 'OFF' },
    point_adjustment: -0.5,
  });
  const b = contract.canonicalDecisionJson({
    rubric: { r1: 'ON', r2: 'OFF' },
    point_adjustment: -0.5,
    grading_reason: 'r1: omitted',
    comment: 'Show the omitted step.',
  });
  assert.equal(a, b);
  assert.equal(
    a,
    '{"rubric":{"r1":"ON","r2":"OFF"},"point_adjustment":-0.5,"grading_reason":"r1: omitted","comment":"Show the omitted step."}',
  );
});

test('sameDecision ignores comment while sameComment ignores rubric refs', () => {
  assert.equal(
    contract.sameDecision(
      { applied_ids: [1, 2], point_adjustment: null, comment: 'a' },
      { applied_ids: [2, 1], point_adjustment: null, comment: 'b' },
    ),
    true,
  );
  assert.equal(
    contract.sameDecision(
      { applied_ids: [1], point_adjustment: 1 },
      { applied_ids: [1], point_adjustment: null },
    ),
    false,
  );
  assert.equal(
    contract.sameComment({ comment: 'same' }, { comment: 'same', applied_ids: [9] }),
    true,
  );
  assert.equal(
    contract.sameComment({ comment: 'a' }, { comment: 'b' }),
    false,
  );
});

test('validateDiscussionResult accepts grade with comment or null grade', () => {
  contract.validateDiscussionResult({
    reply: 'ok',
    grade: null,
  });
  contract.validateDiscussionResult({
    reply: 'regrade',
    grade: {
      rubric: { r1: 'ON', r2: 'OFF' },
      point_adjustment: null,
      grading_reason: '',
      comment: '',
    },
  });
});
