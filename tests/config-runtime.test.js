'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const storage = new Map();
const context = {
  structuredClone,
  URL,
  chrome: {
    runtime: { getURL: file => file },
    storage: {
      local: {
        async get(key) {
          return storage.has(key) ? { [key]: storage.get(key) } : {};
        },
        async set(values) {
          for (const [key, value] of Object.entries(values)) storage.set(key, value);
        },
      },
    },
  },
  async fetch(file) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    return { ok: true, json: async () => JSON.parse(text) };
  },
};
vm.createContext(context);
for (const file of ['config.js', 'config-runtime.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}
const run = code => vm.runInContext(code, context);
const defaults = () => JSON.parse(fs.readFileSync(path.join(root, 'config.default.json'), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));

test('saving stores only the fields that differ from the defaults', async () => {
  storage.clear();
  const config = await run('gsaLoadConfig()');
  config.providers.openrouter.api_key = 'sk-test';
  config.temperature = 0.5;
  await context.gsaSaveConfig(config);
  assert.deepEqual(plain(storage.get('gsaSettings')), {
    temperature: 0.5,
    providers: { openrouter: { api_key: 'sk-test' } },
  });
});

test('a field left at its default follows a newer default', () => {
  const overrides = { providers: { openrouter: { api_key: 'sk-test' } } };
  const newer = defaults();
  newer.system_prompt = 'Newer prompt.';
  const merged = context.gsaMergeConfig(newer, overrides);
  assert.equal(merged.system_prompt, 'Newer prompt.');
  assert.equal(merged.providers.openrouter.api_key, 'sk-test');
});

test('a whole stored config still loads as overrides', () => {
  const stored = defaults();
  stored.system_prompt = 'Mine.';
  const merged = context.gsaMergeConfig(defaults(), stored);
  assert.equal(merged.system_prompt, 'Mine.');
  assert.deepEqual(plain(context.gsaConfigOverrides(defaults(), merged)), { system_prompt: 'Mine.' });
});

test('reset returns to the defaults but keeps keys and the llama.cpp address', () => {
  const config = defaults();
  config.system_prompt = 'Mine.';
  config.providers.openrouter.api_key = 'sk-test';
  config.providers.llama_cpp.api_url = 'http://gpu-box:8080/v1/';
  config.providers.openrouter.models = [];
  const reset = context.gsaResetConfig(defaults(), config);
  assert.equal(reset.system_prompt, defaults().system_prompt);
  assert.deepEqual(plain(reset.providers.openrouter.models), defaults().providers.openrouter.models);
  assert.equal(reset.providers.openrouter.api_key, 'sk-test');
  assert.equal(reset.providers.llama_cpp.api_url, 'http://gpu-box:8080/v1/');
});

test('pages see whether a key is saved, never the key', () => {
  const config = defaults();
  config.providers.openrouter.api_key = 'sk-test';
  const sanitized = context.gsaSanitizeConfig(config);
  assert.equal(sanitized.providers.openrouter.api_key, undefined);
  assert.equal(sanitized.providers.openrouter.api_key_set, true);
  assert.equal(sanitized.providers.deepseek.api_key_set, false);
});

test('setup problem asks for a key, then for a model', () => {
  const config = defaults();
  config.provider = 'openrouter';
  assert.equal(context.gsaSetupProblem(context.gsaSanitizeConfig(config)), 'No model is set up yet. In Settings, connect a local llama.cpp server or add an API key.');
  config.providers.openrouter.api_key = 'sk-test';
  assert.equal(context.gsaSetupProblem(context.gsaSanitizeConfig(config)), null);
  config.provider = 'llama_cpp';
  assert.equal(context.gsaSetupProblem(context.gsaSanitizeConfig(config)), 'No model is set up yet. Add one in Settings.');
});
