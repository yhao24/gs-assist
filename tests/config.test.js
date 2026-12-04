'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'config.js'), 'utf8');
const storage = new Map();
const context = {
  globalThis: null,
  chrome: {
    runtime: {},
    storage: {
      local: {
        async get(keys) {
          const requested = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(requested
            .filter(key => storage.has(key))
            .map(key => [key, storage.get(key)]));
        },
        async set(values) {
          for (const [key, value] of Object.entries(values)) storage.set(key, value);
        },
        async remove(key) {
          storage.delete(key);
        },
      },
    },
  },
};
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'config.js' });

test('evidence selection is remembered per assignment submission', async () => {
  storage.clear();
  await context.gsaSaveEvidenceSelection(100, 2000, ['pdf:9:1'], ['file:3']);
  assert.deepEqual(
    JSON.parse(JSON.stringify(await context.gsaLoadEvidenceSelection(100, 2000))),
    { pageKeys: ['pdf:9:1'], fileKeys: ['file:3'] },
  );
  assert.equal(await context.gsaLoadEvidenceSelection(100, 2001), null);
});

test('question and reference are per question; notes are shared per assignment', async () => {
  storage.clear();
  await context.gsaSaveText(context.gsaQuestionKey(10), 'Problem A');
  await context.gsaSaveText(context.gsaQuestionKey(11), 'Problem B');
  await context.gsaSaveText(context.gsaNotesKey(100), 'Be strict');
  await context.gsaSaveText(context.gsaRefKey(10), 'Answer A');
  await context.gsaSaveText(context.gsaRefKey(11), 'Answer B');

  const for10 = await context.gsaLoadQuestionFields(100, 10);
  assert.equal(for10.question, 'Problem A');
  assert.equal(for10.notes, 'Be strict');
  assert.equal(for10.reference, 'Answer A');
  const for11 = await context.gsaLoadQuestionFields(100, 11);
  assert.equal(for11.question, 'Problem B');
  assert.equal(for11.notes, 'Be strict');
  assert.equal(for11.reference, 'Answer B');

  await context.gsaSaveText(context.gsaQuestionKey(10), '');
  assert.equal((await context.gsaLoadQuestionFields(100, 10)).question, '');
  assert.equal(storage.has('gsaQuestion:10'), false);
});
