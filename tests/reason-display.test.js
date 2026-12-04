'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'reason-display.js'), 'utf8');
const context = { globalThis: null };
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'reason-display.js' });

test('grading reasons parse line and semicolon formats without splitting a phrase', () => {
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.gsaParseGradingReason('r1: Missing units\nr2: Sign error'))),
    [
      { ref: 'r1', phrase: 'Missing units' },
      { ref: 'r2', phrase: 'Sign error' },
    ],
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.gsaParseGradingReason('r1: Missing units; r2: Sign error'))),
    [
      { ref: 'r1', phrase: 'Missing units' },
      { ref: 'r2', phrase: 'Sign error' },
    ],
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.gsaParseGradingReason('r1: Missing units; answer otherwise correct'))),
    [{ ref: 'r1', phrase: 'Missing units; answer otherwise correct' }],
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.gsaParseGradingReason('r1: Correct classification. r2: Binary outcome'))),
    [
      { ref: 'r1', phrase: 'Correct classification.' },
      { ref: 'r2', phrase: 'Binary outcome' },
    ],
  );
  assert.equal(context.gsaParseGradingReason('No rubric reference'), null);
});

test('hierarchical refs retain their complete child path', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(context.gsaParseGradingReason('r1.2: Wrong row\nr2: Missing interpretation'))), [
    { ref: 'r1.2', phrase: 'Wrong row' }, { ref: 'r2', phrase: 'Missing interpretation' },
  ]);
});
