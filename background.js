'use strict';

importScripts('config.js', 'config-runtime.js', 'grade-contract.js', 'provider-messages.js', 'image-prep.js');

const GRADE_FIELD_INSTRUCTIONS = [
  '- rubric: ON or OFF for each leaf ref (ref=rN or ref=rN.M). ui labels on rubric lines identify Gradescope controls.',
  '- point_adjustment: residual score, or null.',
  '- grading_reason: grader-facing notes. One English line per notable issue as "ref: short phrase" (for example r2 or r1.2). When point_adjustment is used, say so. Put calculations in the thinking channel. Empty string when there is nothing to report.',
  '- comment: why points were lost, written according to <comment_style>. Empty string when no points were lost.',
];

const GRADE_OUTPUT_INSTRUCTION = [
  'Return one JSON object with these fields:',
  ...GRADE_FIELD_INSTRUCTIONS,
  'Put detailed reasoning in the thinking channel, not in the JSON.',
].join('\n');

const ASK_OUTPUT_INSTRUCTION = [
  'You are answering a grader about the current submission.',
  'Answer the grader in reply.',
  'When a prior GradeDecision appears as an assistant message, treat it as the current scoring and student-comment decision for this session.',
  'When the grader explicitly asks to regrade or change scoring or the student comment, set grade to a complete GradeDecision using the rubric refs from <rubric>.',
  'Otherwise set grade to null and leave the page unchanged.',
  'Return one JSON object with these fields:',
  '- reply: answer for the grader (not a substitute for grade.comment).',
  '- grade: null for discussion, or { rubric, point_adjustment, grading_reason, comment } for a proposed GradeDecision.',
  'When grade is present, its fields follow these rules:',
  ...GRADE_FIELD_INSTRUCTIONS,
  'Put detailed reasoning in the thinking channel, not in the JSON.',
].join('\n');

// Per session: original page images, text-file bytes and rasterized PDF pages,
// keyed by stable ids so rotating signed URLs still hit.
const sessionCaches = new Map();

function getSessionCache(sessionId, navKey) {
  let entry = sessionCaches.get(sessionId);
  if (!entry) {
    entry = { navKey, images: new Map(), files: new Map(), pdfPages: new Map() };
    sessionCaches.set(sessionId, entry);
  } else if (entry.navKey !== navKey) {
    throw new Error('sessionId belongs to a different submission');
  }
  return entry;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function fetchOk(url, signal, label) {
  const resp = await fetch(url, { signal });
  if (!resp.ok) throw new Error(`${label} fetch failed: ${resp.status}`);
  return resp;
}

async function fetchFileBytes(file, signal, cache) {
  if (!cache.files.has(file.id)) {
    const resp = await fetchOk(file.url, signal, `File ${file.name}`);
    cache.files.set(file.id, new Uint8Array(await resp.arrayBuffer()));
  }
  return cache.files.get(file.id);
}

async function fetchTextFiles(files, signal, port, cache) {
  if (!files.length) return [];
  port.postMessage({ type: 'status', text: 'Fetching student files…' });
  const parts = [];
  for (const file of files) {
    const bytes = await fetchFileBytes(file, signal, cache);
    let content;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (err) {
      throw new Error(`File ${file.name} is not valid UTF-8: ${err.message}`);
    }
    parts.push({ name: file.name, content });
  }
  return parts;
}

// Crop the near-white margin, cap the long edge at 1600px and re-encode as JPEG.
async function prepareImage(blob, label) {
  const started = performance.now();
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  const sourceCanvas = new OffscreenCanvas(width, height);
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
  sourceContext.drawImage(bitmap, 0, 0);
  const crop = gsaNearWhiteCropRect(width, height, sourceContext.getImageData(0, 0, width, height).data);
  const scale = Math.min(1, 1600 / Math.max(crop.width, crop.height));
  const outputWidth = Math.max(1, Math.round(crop.width * scale));
  const outputHeight = Math.max(1, Math.round(crop.height * scale));
  const outputCanvas = new OffscreenCanvas(outputWidth, outputHeight);
  outputCanvas.getContext('2d').drawImage(
    bitmap,
    crop.x, crop.y, crop.width, crop.height,
    0, 0, outputWidth, outputHeight,
  );
  bitmap.close();
  const outputBlob = await outputCanvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  return {
    label,
    original: { width, height, bytes: blob.size },
    cropped: { width: crop.width, height: crop.height },
    output: { width: outputWidth, height: outputHeight, bytes: outputBlob.size },
    elapsedMs: Math.round(performance.now() - started),
    thumbnailDataUrl: `data:image/jpeg;base64,${arrayBufferToBase64(await outputBlob.arrayBuffer())}`,
  };
}

async function buildImageContent(images, signal, port, cache) {
  if (!images.length) return { parts: [], prep: [] };
  port.postMessage({ type: 'status', text: 'Fetching submission images…' });
  const parts = [];
  const prep = [];
  for (const image of images) {
    if (!cache.images.has(image.key)) {
      const resp = await fetchOk(image.url, signal, image.label);
      cache.images.set(image.key, await resp.blob());
    }
    const prepared = await prepareImage(cache.images.get(image.key), image.label);
    prep.push(prepared);
    parts.push({ type: 'text', text: image.label });
    parts.push({ type: 'image_url', image_url: { url: prepared.thumbnailDataUrl } });
  }
  return { parts, prep };
}

function requestHeaders(apiKey) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

async function listProviderModels(provider, apiUrl, apiKey, signal) {
  const request = gsaValidateProviderRequest(provider, apiUrl, apiKey);
  const resp = await fetch(gsaModelsUrl(request.apiUrl), {
    headers: requestHeaders(request.apiKey),
    signal,
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`${gsaProviderDefinition(provider).label} GET /models ${resp.status}: ${err.slice(0, 300)}`);
  }
  const data = await resp.json();
  return (Array.isArray(data.data) ? data.data : [])
    .filter(model => typeof model.id === 'string' && model.id)
    .map(model => provider === 'openrouter'
      ? { id: model.id, supported_parameters: model.supported_parameters, reasoning: model.reasoning }
      : { id: model.id });
}

function llamaThinkingBody(thinking) {
  const body = { chat_template_kwargs: { enable_thinking: thinking.enabled } };
  if (thinking.enabled && thinking.effort) body.reasoning_effort = thinking.effort;
  if (thinking.enabled && thinking.budgetTokens != null) {
    body.thinking_budget_tokens = thinking.budgetTokens;
  }
  return body;
}

function openRouterThinkingBody(thinking, model) {
  if (!thinking.enabled) return { reasoning: { effort: 'none' } };
  if (thinking.effort) return { reasoning: { effort: thinking.effort } };
  const reasoning = { enabled: true };
  if (thinking.budgetTokens != null) {
    if (!model.reasoning?.supports_max_tokens) {
      throw new Error(`Model ${model.id} does not support a reasoning token budget. Select a thinking effort instead.`);
    }
    reasoning.max_tokens = thinking.budgetTokens;
  }
  return { reasoning };
}

function deepSeekThinkingBody(thinking) {
  const body = { thinking: { type: thinking.enabled ? 'enabled' : 'disabled' } };
  if (thinking.enabled && thinking.effort) {
    body.reasoning_effort = { medium: 'high', xhigh: 'high' }[thinking.effort] || thinking.effort;
  }
  return body;
}

function buildProviderBody(body) {
  const common = {
    model: body.model,
    messages: body.messages,
    max_tokens: body.max_tokens,
    stream: true,
  };
  if (body.provider === 'llama_cpp') {
    return {
      ...common,
      cache_prompt: true,
      temperature: body.temperature,
      response_format: {
        type: 'json_schema',
        json_schema: { name: body.schemaName, schema: body.schema },
      },
      ...llamaThinkingBody(body.thinking),
    };
  }
  if (body.provider === 'openrouter') {
    const model = body.openRouterModel;
    const supported = new Set(model.supported_parameters);
    for (const parameter of ['response_format', 'reasoning']) {
      if (!supported.has(parameter)) {
        throw new Error(`Model ${model.id} does not support ${parameter}.`);
      }
    }
    const effort = body.thinking.enabled ? body.thinking.effort : 'none';
    if (effort && Array.isArray(model.reasoning?.supported_efforts)
      && !model.reasoning.supported_efforts.includes(effort)) {
      throw new Error(`Model ${model.id} does not support thinking effort ${effort}.`);
    }
    return {
      ...common,
      session_id: body.sessionId,
      ...(supported.has('temperature') ? { temperature: body.temperature } : {}),
      provider: { require_parameters: true },
      response_format: {
        type: 'json_schema',
        json_schema: { name: body.schemaName, strict: true, schema: body.schema },
      },
      ...openRouterThinkingBody(body.thinking, model),
    };
  }
  return {
    ...common,
    temperature: body.temperature,
    response_format: { type: 'json_object' },
    ...deepSeekThinkingBody(body.thinking),
  };
}

function reasoningDeltaText(delta) {
  if (typeof delta.reasoning_content === 'string') return delta.reasoning_content;
  if (typeof delta.reasoning === 'string') return delta.reasoning;
  if (!Array.isArray(delta.reasoning_details)) return '';
  return delta.reasoning_details.map(item => item?.text || item?.summary || '').join('');
}

// Reads the SSE stream, forwarding thinking and content as they grow. The result counts
// only when the stream reaches [DONE] after finish_reason "stop".
async function streamModel(body, port, signal) {
  const label = gsaProviderDefinition(body.provider).label;
  const resp = await fetch(gsaChatUrl(body.apiUrl), {
    method: 'POST',
    headers: requestHeaders(body.apiKey),
    body: JSON.stringify(buildProviderBody(body)),
    signal,
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`${label} API ${resp.status}: ${err.slice(0, 400)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let content = '';
  let reasoning = '';
  let buffer = '';
  let done = false;
  let finishReason = null;

  function consumeLine(line) {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    if (payload === '[DONE]') {
      done = true;
      return;
    }
    const chunk = JSON.parse(payload);
    if (chunk.error) {
      throw new Error(`${label} stream error ${chunk.error.code || ''}: ${chunk.error.message}`);
    }
    const choice = chunk.choices?.[0];
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    const delta = choice?.delta || {};
    if (delta.refusal) throw new Error(`Model refused the request: ${delta.refusal}`);
    const reasoningText = reasoningDeltaText(delta);
    if (reasoningText) {
      reasoning += reasoningText;
      port.postMessage({ type: 'thinking', text: reasoning });
    }
    if (typeof delta.content === 'string' && delta.content) {
      content += delta.content;
      port.postMessage({ type: 'stream', text: content });
    }
  }

  try {
    while (!done) {
      const { value, done: ended } = await reader.read();
      if (ended) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        consumeLine(line.trimEnd());
        if (done) break;
      }
    }
    if (!done && buffer) consumeLine(buffer.trimEnd());
  } finally {
    await reader.cancel();
  }
  if (!done) throw new Error('Model stream ended before [DONE].');
  if (finishReason !== 'stop') {
    throw new Error(`Model generation did not complete: ${finishReason || 'missing finish reason'}.`
      + (finishReason === 'length' ? ' Increase Max tokens or lower Thinking effort.' : ''));
  }
  return { content, reasoning };
}

let creatingPdfOffscreen = null;

async function ensurePdfOffscreen() {
  const existing = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL('pdf-offscreen.html')],
  });
  if (existing.length) return;
  creatingPdfOffscreen ??= chrome.offscreen.createDocument({
    url: 'pdf-offscreen.html',
    reasons: ['BLOBS'],
    justification: 'Rasterize student PDF pages to JPEG images for grading',
  }).finally(() => {
    creatingPdfOffscreen = null;
  });
  await creatingPdfOffscreen;
}

function pdfPagesFromRaster(file, images) {
  return images.map(({ n, dataUrl }) => ({
    key: `pdf:${file.id}:${n}`,
    url: dataUrl,
    thumb: dataUrl,
    n,
    assigned: false,
    origin: 'pdf',
    fileName: file.name,
  }));
}

async function rasterizePdfs(files, sessionId, navKey) {
  const cache = getSessionCache(sessionId, navKey);
  const pages = [];
  for (const file of files) {
    if (!cache.pdfPages.has(file.id)) {
      await ensurePdfOffscreen();
      const response = await chrome.runtime.sendMessage({
        target: 'pdf-offscreen',
        type: 'rasterize',
        id: file.id,
        name: file.name,
        url: file.url,
      });
      if (!response.ok) throw new Error(response.error);
      cache.pdfPages.set(file.id, pdfPagesFromRaster(file, response.pages));
    }
    pages.push(...cache.pdfPages.get(file.id));
  }
  return pages;
}

function phaseSpec(msg) {
  if (msg.type === 'grade') {
    return {
      schema: gsaGradeContract.gradeDecisionSchema(msg.rubricRefs),
      schemaName: 'grade_decision',
      instruction: GRADE_OUTPUT_INSTRUCTION,
      validate: gsaGradeContract.validateGradeDecision,
    };
  }
  return {
    schema: gsaGradeContract.discussionSchema(msg.rubricRefs),
    schemaName: 'discussion_result',
    instruction: ASK_OUTPUT_INSTRUCTION,
    validate: gsaGradeContract.validateDiscussionResult,
  };
}

async function runStreamRequest(port, msg, controller) {
  const config = await gsaLoadConfig();
  const provider = config.provider;
  const providerConfig = gsaProviderConfig(config);
  const profile = gsaModelById(providerConfig, msg.model);
  if (!profile) throw new Error(`Model ${msg.model} is not in ${gsaProviderDefinition(provider).label} config`);
  const thinking = gsaThinkingRequest(profile, msg.thinking, config.thinking_budget_tokens);
  const request = gsaValidateProviderRequest(provider, providerConfig.api_url, providerConfig.api_key);
  let openRouterModel;
  if (provider === 'openrouter') {
    const models = await listProviderModels(provider, request.apiUrl, request.apiKey, controller.signal);
    openRouterModel = models.find(model => model.id === profile.id);
    if (!openRouterModel) throw new Error(`OpenRouter model ${profile.id} is not available.`);
  }
  const phase = phaseSpec(msg);

  if (!msg.imageUrls.length && !msg.textFiles.length) throw new Error('Select at least one page or file');
  const cache = getSessionCache(msg.sessionId, msg.navKey);
  const codeParts = await fetchTextFiles(msg.textFiles, controller.signal, port, cache);
  const images = await buildImageContent(msg.imageUrls, controller.signal, port, cache);
  const frozenUserContent = gsaProviderMessages.buildFrozenUserContent(msg.contextText, {
    codeParts,
    imageParts: images.parts,
  });
  const messages = gsaProviderMessages.buildMessages(msg, config, frozenUserContent, phase);

  port.postMessage({ type: 'status', text: 'Analyzing with AI…' });
  const { content, reasoning } = await streamModel({
    provider,
    openRouterModel,
    apiUrl: request.apiUrl,
    apiKey: request.apiKey,
    model: profile.id,
    temperature: config.temperature,
    max_tokens: config.max_tokens,
    thinking,
    schema: phase.schema,
    schemaName: phase.schemaName,
    messages,
    sessionId: msg.sessionId,
  }, port, controller.signal);

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    throw new Error(`JSON.parse failed: ${err.message}\n${content}`);
  }
  phase.validate(parsed);
  port.postMessage({ type: 'result', data: parsed, reasoning, imagePrep: images.prep });
}

// llama-server rejects requests whose Origin is not on its --cors-origins list, and
// Chrome stamps chrome-extension://<id> on every fetch from this worker. The server
// is reached with a granted host permission, so drop Origin from the extension's own
// requests instead of asking every grader to restart llama-server with a flag.
const STRIP_ORIGIN_RULE_ID = 1;

chrome.runtime.onInstalled.addListener(() => {
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [STRIP_ORIGIN_RULE_ID],
    addRules: [{
      id: STRIP_ORIGIN_RULE_ID,
      condition: { initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] },
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'Origin', operation: 'remove' }],
      },
    }],
  });
});

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'grade') return;
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());
  port.onMessage.addListener(async msg => {
    try {
      await runStreamRequest(port, msg, controller);
    } catch (err) {
      if (err.name === 'AbortError') return;
      port.postMessage({ type: 'error', error: err.message });
    }
  });
});

function respondWith(promise, sendResponse) {
  promise
    .then(value => sendResponse({ ok: true, ...value }))
    .catch(err => sendResponse({ ok: false, error: err.message }));
  return true;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.type) {
    case 'rasterizePdfs':
      return respondWith(
        rasterizePdfs(msg.files, msg.sessionId, msg.navKey).then(pages => ({ pages })),
        sendResponse,
      );
    case 'getConfig':
      return respondWith(gsaLoadConfig().then(config => ({ config: gsaSanitizeConfig(config) })), sendResponse);
    case 'checkModels':
      return respondWith(
        listProviderModels(msg.provider, msg.apiUrl, msg.apiKey).then(models => ({ models })),
        sendResponse,
      );
    case 'clearSession':
      sessionCaches.delete(msg.sessionId);
      sendResponse({ ok: true });
      return;
    case 'openOptions':
      chrome.runtime.openOptionsPage();
      sendResponse({ ok: true });
  }
});
