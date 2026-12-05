'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const providerSource = fs.readFileSync(path.join(__dirname, '..', 'provider-messages.js'), 'utf8');

const offscreenMessages = [];
const context = {
  globalThis: null,
  importScripts() {},
  fetch: async url => {
    if (String(url).includes('/text')) {
      const bytes = new TextEncoder().encode('plot(x)\nanswer <- 42\n');
      return { ok: true, async arrayBuffer() { return bytes.slice().buffer; } };
    }
    const bytes = new Uint8Array([37, 80, 68, 70]);
    return { ok: true, async arrayBuffer() { return bytes.buffer; } };
  },
    TextDecoder,
  TextEncoder,
  URL,
  chrome: {
    runtime: {
      getURL: file => `chrome-extension://test/${file}`,
      getContexts: async () => [],
      async sendMessage(msg) {
        offscreenMessages.push(msg);
        if (msg?.target === 'pdf-offscreen' && msg?.type === 'rasterize') {
          return {
            ok: true,
            pages: [{ n: 1, dataUrl: 'data:image/jpeg;base64,AAA' }],
          };
        }
        return { ok: false, error: 'unexpected message' };
      },
      onConnect: { addListener() {} },
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
    },
    offscreen: { createDocument: async () => {} },
  },
};
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'background.js' });
const providerContext = { globalThis: null };
providerContext.globalThis = providerContext;
vm.runInNewContext(providerSource, providerContext, { filename: 'provider-messages.js' });

test('fetched text files enter the same frozen student prefix as provider content', async () => {
  const parts = await context.fetchTextFiles([
    { id: 90, name: 'hw2.R', url: 'https://s3.test/text/90?sig=one' },
  ], undefined, { postMessage() {} }, context.getSessionCache('text-session', 'submission:text'));
  const frozen = providerContext.gsaProviderMessages.buildFrozenUserContent('RUBRIC', {
    codeParts: parts,
  });
  const text = frozen.map(part => part.text || '').join('\n');
  assert.match(text, /<file name="hw2\.R">[\s\S]*answer <- 42/);
  assert.match(text, /Code-specific grading notes/);
});

test('PDF page records use stable file/page keys', () => {
  const pages = context.pdfPagesFromRaster(
    { id: 77, name: 'hw2.pdf' },
    [
      { n: 1, dataUrl: 'data:image/jpeg;base64,AAA' },
      { n: 2, dataUrl: 'data:image/jpeg;base64,BBB' },
    ],
  );
  assert.deepEqual(pages.map(page => page.key), ['pdf:77:1', 'pdf:77:2']);
  assert.deepEqual(pages.map(page => [page.origin, page.assigned, page.fileName]), [
    ['pdf', false, 'hw2.pdf'],
    ['pdf', false, 'hw2.pdf'],
  ]);
});

test('PDF rasterize asks the offscreen document to fetch the signed URL', async () => {
  offscreenMessages.length = 0;
  const pages = await context.rasterizePdfs(
    [{ id: 12, name: 'hw2.pdf', url: 'https://s3.test/12?sig=one' }],
    'pdf-port-session',
    'submission:12',
  );
  assert.equal(offscreenMessages.length, 1);
  assert.equal(offscreenMessages[0].target, 'pdf-offscreen');
  assert.equal(offscreenMessages[0].type, 'rasterize');
  assert.equal(offscreenMessages[0].id, 12);
  assert.equal(offscreenMessages[0].name, 'hw2.pdf');
  assert.equal(offscreenMessages[0].url, 'https://s3.test/12?sig=one');
  assert.equal(pages[0].key, 'pdf:12:1');
});

test('file bytes are cached per evidence session', async () => {
  let fetchCount = 0;
  const originalFetch = context.fetch;
  context.fetch = async () => {
    fetchCount += 1;
    const bytes = new Uint8Array([37, 80, 68, 70]);
    return { ok: true, async arrayBuffer() { return bytes.buffer; } };
  };
  const file = { id: 78, name: 'hw2.R', url: 'https://s3.test/78?sig=one' };
  const cacheA = context.getSessionCache('pdf-cache-session-a', 'submission:78');
  await context.fetchFileBytes(file, { aborted: false }, cacheA);
  await context.fetchFileBytes(file, { aborted: false }, cacheA);
  const cacheB = context.getSessionCache('pdf-cache-session-b', 'submission:78');
  await context.fetchFileBytes(file, { aborted: false }, cacheB);
  context.fetch = originalFetch;
  assert.equal(fetchCount, 2);
});
