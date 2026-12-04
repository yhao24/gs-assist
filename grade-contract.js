'use strict';

(function (root) {

const GRADE_DECISION_FIELDS = Object.freeze([
  'rubric',
  'point_adjustment',
  'grading_reason',
  'comment',
]);

const RUBRIC_STATES = Object.freeze(['ON', 'OFF']);

function assertRubricRefs(refs) {
  if (!Array.isArray(refs) || !refs.length || !refs.every(ref => typeof ref === 'string' && ref)) {
    throw new Error('rubricRefs must be a non-empty string array.');
  }
  if (new Set(refs).size !== refs.length) throw new Error('rubricRefs contains duplicate refs.');
}

function gradeDecisionSchema(refs) {
  assertRubricRefs(refs);
  return {
    type: 'object',
    additionalProperties: false,
    required: [...GRADE_DECISION_FIELDS],
    properties: {
      rubric: {
        type: 'object',
        additionalProperties: false,
        required: [...refs],
        properties: Object.fromEntries(refs.map(ref => [ref, { type: 'string', enum: [...RUBRIC_STATES] }])),
      },
      point_adjustment: { type: ['number', 'null'] },
      grading_reason: { type: 'string' },
      comment: { type: 'string' },
    },
  };
}

function discussionSchema(refs) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['reply', 'grade'],
    properties: {
      reply: { type: 'string' },
      grade: { anyOf: [{ type: 'null' }, gradeDecisionSchema(refs)] },
    },
  };
}

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} is not an object.`);
  }
}

function assertExactKeys(value, required, label) {
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      throw new Error(`${label} is missing ${key}.`);
    }
  }
  for (const key of Object.keys(value)) {
    if (!required.includes(key)) {
      throw new Error(`${label} has unexpected field ${key}.`);
    }
  }
}

function normalizePoints(p) {
  if (p == null || p === '') return null;
  const n = Number(p);
  return Number.isFinite(n) ? n : null;
}

function validateGradeDecision(value) {
  assertObject(value, 'GradeDecision');
  assertExactKeys(value, GRADE_DECISION_FIELDS, 'GradeDecision');
  assertObject(value.rubric, 'rubric');
  for (const [ref, state] of Object.entries(value.rubric)) {
    if (!RUBRIC_STATES.includes(state)) throw new Error(`rubric ${ref} must be ON or OFF.`);
  }
  if (value.point_adjustment !== null && (
    typeof value.point_adjustment !== 'number' || !Number.isFinite(value.point_adjustment)
  )) {
    throw new Error('point_adjustment must be a number or null.');
  }
  if (typeof value.grading_reason !== 'string') {
    throw new Error('grading_reason must be a string.');
  }
  if (typeof value.comment !== 'string') {
    throw new Error('comment must be a string.');
  }
  return value;
}

function validateDiscussionResult(value) {
  assertObject(value, 'DiscussionResult');
  assertExactKeys(value, ['reply', 'grade'], 'DiscussionResult');
  if (typeof value.reply !== 'string') throw new Error('reply must be a string.');
  if (value.grade !== null) validateGradeDecision(value.grade);
  return value;
}

function decisionToJson(decision) {
  return {
    rubric: { ...decision.rubric },
    point_adjustment: decision.point_adjustment == null ? null : Number(decision.point_adjustment),
    grading_reason: String(decision.grading_reason || ''),
    comment: String(decision.comment || ''),
  };
}

function canonicalDecisionJson(decision) {
  return JSON.stringify(decisionToJson(decision));
}

function sameDecision(a, b) {
  const aIds = new Set((a.applied_ids || []).map(Number));
  const bIds = new Set((b.applied_ids || []).map(Number));
  if (aIds.size !== bIds.size) return false;
  for (const id of aIds) {
    if (!bIds.has(id)) return false;
  }
  return normalizePoints(a.point_adjustment) === normalizePoints(b.point_adjustment);
}

function sameComment(a, b) {
  return String(a.comment || '') === String(b.comment || '');
}

function hasDecision(state) {
  return (state.applied_ids || []).length > 0 || state.point_adjustment != null;
}

root.gsaGradeContract = Object.freeze({
  gradeDecisionSchema,
  discussionSchema,
  validateGradeDecision,
  validateDiscussionResult,
  decisionToJson,
  canonicalDecisionJson,
  sameDecision,
  sameComment,
  hasDecision,
  normalizePoints,
});

})(globalThis);
