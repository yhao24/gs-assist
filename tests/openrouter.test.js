'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const defaults = JSON.parse(fs.readFileSync(path.join(root, 'config.default.json'), 'utf8'));
const model = {
  id: 'openai/gpt-6-luna',
  supported_parameters: ['reasoning', 'max_tokens', 'response_format', 'structured_outputs'],
  reasoning: { supported_efforts: ['max', 'xhigh', 'high', 'medium', 'low', 'none'] },
};
const decision = {
  rubric: { 'r1.1': 'ON', 'r1.2': 'OFF', r2: 'OFF' }, point_adjustment: null, grading_reason: '', comment: '',
};

function event(value) {
  return `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\r\n\r\n`;
}

function createWorker(stream, remoteModel = model) {
  const config = structuredClone(defaults);
  config.provider = 'openrouter';
  config.providers.openrouter.api_key = 'test-key';
  config.thinking_budget_tokens = 2048;
  const requests = [];
  const posted = [];
  const context = vm.createContext({
    URL, TextDecoder, TextEncoder, Response, structuredClone,
    chrome: {
      storage: { local: { async get() { return { gsaSettings: config }; } } },
      runtime: {
        getURL: file => `chrome-extension://test/${file}`,
        onConnect: { addListener() {} }, onMessage: { addListener() {} },
        onInstalled: { addListener() {} },
      },
    },
    async fetch(url, init) {
      requests.push({ url, init });
      if (url === 'chrome-extension://test/config.default.json') return Response.json(defaults);
      if (url === 'https://openrouter.ai/api/v1/models') return Response.json({ data: [remoteModel] });
      if (url === 'https://files.test/answer') return new Response('M = C^-1 (B+2I) A');
      if (url === 'https://openrouter.ai/api/v1/chat/completions') {
        const bytes = new TextEncoder().encode(stream);
        return new Response(new ReadableStream({
          start(controller) {
            for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
            controller.close();
          },
        }));
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
    importScripts(...files) {
      for (const file of files) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
    },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), context);
  return {
    context, config, requests, posted,
    run(type = 'grade') {
      return context.runStreamRequest({ postMessage: msg => posted.push(msg) }, {
        type, model: model.id, thinking: 'medium', sessionId: 'test-session', navKey: 'submission:1',
        contextText: '<rubric>r1.1: correct; r1.2: partial; r2: incorrect</rubric>',
        rubricRefs: ['r1.1', 'r1.2', 'r2'],
        imageUrls: [], textFiles: [{ id: 1, name: 'answer.txt', url: 'https://files.test/answer' }],
        history: [], question: 'Explain the score.',
      }, new AbortController());
    },
  };
}

test('Grade and Ask carry Medium through config, capabilities and HTTP body', async () => {
  for (const type of ['grade', 'ask']) {
    const data = type === 'grade' ? decision : { reply: '评分说明', grade: null };
    const stream = ': OPENROUTER PROCESSING\r\n\r\n'
      + event({ choices: [{ delta: { reasoning_details: [{ type: 'reasoning.summary', summary: 'Summary.' }] } }] })
      + event({ choices: [{ delta: { content: JSON.stringify(data) }, finish_reason: 'stop' }] })
      + event({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8 } })
      + event('[DONE]');
    const worker = createWorker(stream);
    await worker.run(type);
    const http = worker.requests.find(request => request.init?.method === 'POST');
    const body = JSON.parse(http.init.body);
    assert.equal(http.init.headers.Authorization, 'Bearer test-key');
    assert.equal(body.model, model.id);
    assert.deepEqual(body.reasoning, { effort: 'medium' });
    assert.equal('temperature' in body, false);
    assert.equal(body.provider.require_parameters, true);
    assert.equal(body.response_format.json_schema.strict, true);
    const schema = body.response_format.json_schema.schema;
    const gradeSchema = type === 'grade' ? schema : schema.properties.grade.anyOf[1];
    assert.deepEqual(gradeSchema.properties.rubric.required, ['r1.1', 'r1.2', 'r2']);
    assert.match(JSON.stringify(body.messages), /C\^-1/);
    const result = worker.posted.find(msg => msg.type === 'result');
    assert.deepEqual(JSON.parse(JSON.stringify(result.data)), data);
    assert.equal(result.reasoning, 'Summary.');
  }
});

test('a model supporting temperature receives the configured temperature', async () => {
  const stream = event({ choices: [{ delta: { content: JSON.stringify(decision) }, finish_reason: 'stop' }] })
    + event('[DONE]');
  const worker = createWorker(stream, { ...model, supported_parameters: [...model.supported_parameters, 'temperature'] });
  await worker.run();
  const body = JSON.parse(worker.requests.find(request => request.init?.method === 'POST').init.body);
  assert.equal(body.temperature, defaults.temperature);
});

test('stream failures never deliver a GradeDecision even after complete JSON', async () => {
  const content = event({ choices: [{ delta: { content: JSON.stringify(decision) } }] });
  const upstreamError = event({ error: { code: 503, message: 'Provider disconnected' }, choices: [{ delta: {}, finish_reason: 'error' }] });
  const cases = [
    [upstreamError, /503: Provider disconnected/],
    [content + upstreamError, /503: Provider disconnected/],
    [content + event({ choices: [{ delta: {}, finish_reason: 'length' }] }) + event('[DONE]'), /length.*Max tokens/],
    [content + event({ choices: [{ delta: {}, finish_reason: 'content_filter' }] }) + event('[DONE]'), /content_filter/],
    [content + event({ choices: [{ delta: {}, finish_reason: 'stop' }] }), /before \[DONE\]/],
    [content + event('[DONE]'), /missing finish reason/],
    [event({ choices: [{ delta: { refusal: 'Cannot process this request' } }] }), /Model refused/],
  ];
  for (const [stream, error] of cases) {
    const worker = createWorker(stream);
    await assert.rejects(worker.run(), error);
    assert.equal(worker.posted.some(msg => msg.type === 'result'), false);
  }
});

test('configured effort is checked against live OpenRouter capabilities', async () => {
  const worker = createWorker('', { ...model, reasoning: { supported_efforts: ['low'] } });
  await assert.rejects(worker.run(), /does not support thinking effort medium/);
  assert.equal(worker.requests.some(request => request.init?.method === 'POST'), false);
});

test('provider or model changes select the new default instead of inheriting Low', () => {
  const { context, config } = createWorker('');
  const saved = { provider: 'llama_cpp', model: 'local-model', thinking: 'low' };
  const selected = context.gsaPanelModelSelection(config, saved);
  assert.deepEqual(JSON.parse(JSON.stringify(selected)), { model: model.id, thinking: 'medium' });
  assert.equal(context.gsaPanelModelSelection(config, { provider: 'openrouter', model: 'other-model', thinking: 'low' }).thinking, 'medium');
  assert.equal(context.gsaPanelModelSelection(config, { provider: 'openrouter', model: model.id, thinking: 'high' }).thinking, 'high');
});
