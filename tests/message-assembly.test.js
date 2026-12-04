'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadModule(filename) {
  const source = fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
  const context = { globalThis: null };
  context.globalThis = context;
  vm.runInNewContext(source, context, { filename });
  return context;
}

const msgCtx = loadModule('provider-messages.js');
const messages = msgCtx.gsaProviderMessages;

test('Grade and Ask keep shared system + frozen user prefix roles', () => {
  const config = { system_prompt: 'shared principles only', comment_prompt: 'Use short error statements.' };
  const frozen = messages.buildFrozenUserContent('PREFIX', {
    imageParts: [
      { type: 'text', text: 'Page 1' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } },
    ],
  });
  const decisionJson = '{"rubric":{"r1":"ON","r2":"OFF"},"point_adjustment":null,"grading_reason":"","comment":""}';

  const gradeMsgs = messages.buildMessages(
    { type: 'grade' },
    config,
    frozen,
    { instruction: 'GRADE_INSTRUCTION' },
  );
  assert.equal(gradeMsgs[0].role, 'system');
  assert.ok(gradeMsgs[0].content.startsWith(`${config.system_prompt}\n\n<comment_style>\n${config.comment_prompt}\n</comment_style>`));
  assert.equal(gradeMsgs[0].content, [
    config.system_prompt,
    `<comment_style>\n${config.comment_prompt}\n</comment_style>`,
    messages.SCORING_RULES,
  ].join('\n\n'));
  assert.equal(gradeMsgs[1].role, 'user');
  assert.deepEqual(JSON.parse(JSON.stringify(gradeMsgs[1].content)), JSON.parse(JSON.stringify(frozen)));
  assert.equal(gradeMsgs[2].content, 'GRADE_INSTRUCTION');

  const askMsgs = messages.buildMessages(
    {
      type: 'ask',
      gradeDecisionJson: decisionJson,
      history: [{ role: 'user', content: 'why r2?' }],
      question: 'regrade please',
    },
    config,
    frozen,
    { instruction: 'ASK_INSTRUCTION' },
  );
  assert.equal(askMsgs[2].content, decisionJson);
  assert.equal(askMsgs[0].content, gradeMsgs[0].content);
  assert.equal(askMsgs[3].content, 'why r2?');
  assert.equal(askMsgs[4].content, 'ASK_INSTRUCTION\n\nregrade please');
  const edited = messages.buildMessages({ type: 'grade' },
    { ...config, comment_prompt: 'Use numbered errors.' }, frozen, { instruction: 'GRADE_INSTRUCTION' });
  assert.match(edited[0].content, /Use numbered errors\./);
  assert.doesNotMatch(edited[0].content, /Use short error statements\./);
});

test('frozen student answer omits empty blocks and keeps code before images', () => {
  const images = [
    { type: 'text', text: 'Page 1' },
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } },
  ];
  const imagesOnly = messages.buildFrozenUserContent('RUBRIC', { imageParts: images });
  const imagesText = JSON.stringify(imagesOnly);
  assert.match(imagesText, /<student_answer>/);
  assert.match(imagesText, /<student_answer_images>/);
  assert.doesNotMatch(imagesText, /<student_answer_code>/);
  assert.doesNotMatch(imagesText, /<file name=/);

  const codeOnly = messages.buildFrozenUserContent('RUBRIC', {
    codeParts: [{ name: 'hw2.R', content: 'plot(x)\n' }],
  });
  const codeOnlyText = JSON.stringify(codeOnly);
  assert.match(codeOnlyText, /<student_answer_code>/);
  assert.match(codeOnlyText, /plot\(x\)/);
  assert.doesNotMatch(codeOnlyText, /<student_answer_images>/);
  assert.doesNotMatch(codeOnlyText, /<\/student_answer_images>/);
  assert.match(codeOnlyText, /Code-specific grading notes/);

  const both = messages.buildFrozenUserContent('RUBRIC', {
    codeParts: [{ name: 'hw2.R', content: 'plot(x)' }],
    imageParts: images,
  });
  const bothText = both.map(part => part.text || '').join('');
  assert.ok(bothText.indexOf('<student_answer_code>') < bothText.indexOf('<student_answer_images>'));
  assert.match(bothText, /<\/student_answer_images><\/student_answer>/);
});

test('Grade and Ask receive assignment instructions once in the system message', () => {
  const config = { system_prompt: 'Grading principles.', comment_prompt: 'Short comments.' };
  const frozen = messages.buildFrozenUserContent('RUBRIC', {
    codeParts: [{ name: 'hw2.R', content: 'plot(x)' }],
  });
  for (const type of ['grade', 'ask']) {
    const assembled = messages.buildMessages({
      type, gradingInstructions: 'Prefer PDF plots.', history: [], question: 'Explain the score.',
    }, config, frozen, { instruction: 'Output rules.' });
    assert.match(assembled[0].content, /<grading_instructions>\nPrefer PDF plots\.\n<\/grading_instructions>/);
    assert.equal((JSON.stringify(assembled).match(/<grading_instructions>/g) || []).length, 1);
    assert.doesNotMatch(JSON.stringify(assembled.slice(1)), /Prefer PDF plots\./);
  }
  const withoutInstructions = messages.buildMessages({ type: 'grade', gradingInstructions: '' },
    config, frozen, { instruction: 'Output rules.' });
  assert.doesNotMatch(withoutInstructions[0].content, /<grading_instructions>\n/);
});

test('scoring rules appear once in the system message', () => {
  const config = { system_prompt: 'Role.', comment_prompt: 'Plain comments.' };
  const frozen = messages.buildFrozenUserContent('RUBRIC', {});
  const assembled = messages.buildMessages({ type: 'grade' }, config, frozen, { instruction: 'Output rules.' });
  const system = assembled[0].content;
  assert.equal((system.match(/Score equals the sum of ON leaf weights plus point_adjustment\./g) || []).length, 1);
  assert.match(system, /residual score that leaf weights cannot express/);
  assert.equal((system.match(/Group headers are not refs/g) || []).length, 1);
  assert.match(system, /The comment field follows <comment_style> only/);
  assert.match(system, /<comment_style>\nPlain comments\.\n<\/comment_style>/);
});
