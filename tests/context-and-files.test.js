'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadModule(filename, context = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
  const vmContext = { ...context, globalThis: null };
  vmContext.globalThis = vmContext;
  vm.runInNewContext(source, vmContext, { filename });
  return vmContext;
}

const rubricContext = loadModule('rubric-ref.js');
const contextModule = loadModule('context.js', {
  gsaRubricRefs: rubricContext.gsaRubricRefs,
});
const providerContext = loadModule('provider-messages.js');

function snapshot(props) {
  return { question: props.question, rubric: rubricContext.gsaRubricRefs.buildIndex(props.rubric_items, props.rubric_item_groups, props.question) };
}

test('rubric copy stays rubric-only while frozen content owns student tags', () => {
  const props = {
    question: { scoring_type: 'positive', weight: 10 },
    rubric_items: [{ id: 1, position: 1, weight: 10, description: 'Correct result' }],
    rubric_item_groups: [],
  };
  const built = contextModule.gsaContext.buildContextText(snapshot(props), {
    questionText: 'Solve the problem',
    notes: 'Use the stated units.',
    reference: '42',
  });
  assert.equal(built.notes, 'Use the stated units.');
  assert.doesNotMatch(built.text, /grading_instructions|grader_notes/);
  const copied = contextModule.gsaContext.copyRubricText(snapshot(props), 'Solve the problem', '42', 'Use the stated units.');
  assert.doesNotMatch(copied, /<student_answer(?:_|>)/);
  assert.match(copied, /<\/reference_solution>\n\n<grading_instructions>\nUse the stated units\.\n<\/grading_instructions>/);
  assert.equal((copied.match(/<grading_instructions>/g) || []).length, 1);

  const frozen = providerContext.gsaProviderMessages.buildFrozenUserContent(built.text, {
    codeParts: [{ name: 'hw2.R', content: 'answer <- 42' }],
  });
  const text = frozen.map(part => part.text || '').join('\n');
  assert.match(text, /<student_answer>.*<student_answer_code>/s);
  assert.match(text, /answer <- 42/);
  assert.doesNotMatch(text, /<grading_instructions>/);
  const messages = providerContext.gsaProviderMessages.buildMessages(
    { type: 'grade', gradingInstructions: built.notes },
    { system_prompt: 'Grade the work.', comment_prompt: 'Be concise.' },
    frozen, { instruction: 'Return JSON.' },
  );
  assert.match(messages[0].content, /<grading_instructions>\nUse the stated units\.\n<\/grading_instructions>/);
});

test('rubric copy and model context express signed score changes while keeping raw weights', () => {
  const props = {
    question: { scoring_type: 'negative', weight: 5 },
    rubric_items: [
      { id: 1, position: 0, weight: '0.0', description: 'Correct' },
      { id: 2, position: 1, weight: '3.5', description: 'Wrong side' },
      { id: 3, position: 2, weight: '-1.0', description: 'Bonus' },
    ], rubric_item_groups: [],
  };
  const built = contextModule.gsaContext.buildContextText(snapshot(props));
  const copied = contextModule.gsaContext.copyRubricText(snapshot(props), '', '');
  assert.equal(copied, built.text);
  assert.match(built.text, /ref=r1 weight=0\.0/);
  assert.match(built.text, /ref=r2 weight=-3\.5/);
  assert.match(built.text, /ref=r3 weight=\+1\.0/);
  assert.equal(props.rubric_items[1].weight, '3.5');
  assert.equal(built.items[1].weight, '3.5');
  const positive = contextModule.gsaContext.buildContextText(snapshot({
    ...props, question: { scoring_type: 'positive', weight: 5 },
  }));
  assert.match(positive.text, /ref=r2 weight=\+3\.5/);
  assert.match(positive.text, /ref=r3 weight=-1\.0/);
});

test('group context lists complete nested refs and the selection rule', () => {
  const many = contextModule.gsaContext.buildContextText(snapshot({
    question: { scoring_type: 'positive', weight: 6 },
    rubric_items: [
      { id: 1, group_id: 9, position: 0, weight: 4, description: 'Correct matrix' },
      { id: 2, group_id: null, position: 1, weight: 1, description: 'Rows' },
    ],
    rubric_item_groups: [{ id: 9, position: 0, description: 'Matrix', mutually_exclusive: false }],
  }));
  assert.match(many.text, /group=g1 ui=1: any of its children may be ON\n  Matrix\n  - ref=r1\.1 weight=\+4\.0 ui=1·Q/);
  assert.match(many.text, /- ref=r2 weight=\+1\.0 ui=2/);

  const one = contextModule.gsaContext.buildContextText(snapshot({
    question: { scoring_type: 'positive', weight: 4 },
    rubric_items: [
      { id: 1, group_id: 9, position: 0, weight: 4, description: 'Correct matrix' },
      { id: 2, group_id: 9, position: 1, weight: 2, description: 'Partial matrix' },
    ],
    rubric_item_groups: [{ id: 9, position: 0, description: 'Matrix', mutually_exclusive: true }],
  }));
  assert.match(one.text, /group=g1 ui=1: at most one child ON\n  Matrix\n  - ref=r1\.1 weight=\+4\.0 ui=1·Q/);
});
