'use strict';

const GSA_STORAGE_KEY = 'gsaSettings';
const GSA_PROVIDER_IDS = ['llama_cpp', 'openrouter', 'deepseek'];
const GSA_THINKING_LEVELS = ['off', 'on', 'low', 'medium', 'high', 'xhigh', 'max'];
const GSA_THINKING_LABELS = {
  off: 'Off',
  on: 'On',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
};

const GSA_PROVIDER_DEFS = Object.freeze({
  llama_cpp: Object.freeze({
    label: 'llama.cpp',
    apiUrl: null,
    apiUrlEditable: true,
    apiKeyRequired: false,
    supportsThinkingBudget: true,
  }),
  openrouter: Object.freeze({
    label: 'OpenRouter',
    apiUrl: 'https://openrouter.ai/api/v1/',
    apiUrlEditable: false,
    apiKeyRequired: true,
    supportsThinkingBudget: true,
  }),
  deepseek: Object.freeze({
    label: 'DeepSeek',
    apiUrl: 'https://api.deepseek.com/',
    apiUrlEditable: false,
    apiKeyRequired: true,
    supportsThinkingBudget: false,
  }),
});

function gsaProviderDefinition(provider) {
  const def = GSA_PROVIDER_DEFS[provider];
  if (!def) throw new Error(`Unknown provider: ${provider}`);
  return def;
}

function gsaProviderConfig(config) {
  const providerConfig = config?.providers?.[config.provider];
  if (!providerConfig) throw new Error(`Provider config is missing: ${config?.provider || '(empty)'}`);
  return providerConfig;
}

// What stops a request before it is sent, as a sentence for the grader; null when ready.
function gsaSetupProblem(config) {
  const def = gsaProviderDefinition(config.provider);
  const providerConfig = gsaProviderConfig(config);
  if (def.apiKeyRequired && !providerConfig.api_key_set) {
    return 'No model is set up yet. In Settings, connect a local llama.cpp server or add an API key.';
  }
  if (!providerConfig.models.length) return 'No model is set up yet. Add one in Settings.';
  return null;
}

function gsaStorageGet(keys) {
  return chrome.storage.local.get(keys);
}

function gsaStorageSet(obj) {
  return chrome.storage.local.set(obj);
}

async function gsaRequestConfig() {
  const resp = await chrome.runtime.sendMessage({ type: 'getConfig' });
  if (!resp?.ok) throw new Error(resp?.error || 'getConfig failed');
  return resp.config;
}

function gsaNotesKey(assignmentId) {
  return `gsaNotes:${assignmentId}`;
}

function gsaQuestionKey(questionId) {
  return `gsaQuestion:${questionId}`;
}

function gsaRefKey(questionId) {
  return `gsaRef:${questionId}`;
}

function gsaEvidenceSelectionKey(assignmentId, assignmentSubmissionId) {
  return `gsaEvidenceSel:${assignmentId}:${assignmentSubmissionId}`;
}

async function gsaLoadEvidenceSelection(assignmentId, assignmentSubmissionId) {
  const key = gsaEvidenceSelectionKey(assignmentId, assignmentSubmissionId);
  return (await gsaStorageGet(key))[key] || null;
}

function gsaSaveEvidenceSelection(assignmentId, assignmentSubmissionId, pageKeys, fileKeys) {
  const key = gsaEvidenceSelectionKey(assignmentId, assignmentSubmissionId);
  return gsaStorageSet({ [key]: { pageKeys, fileKeys } });
}

async function gsaLoadQuestionFields(assignmentId, questionId) {
  const nk = gsaNotesKey(assignmentId);
  const qk = gsaQuestionKey(questionId);
  const rk = gsaRefKey(questionId);
  const stored = await gsaStorageGet([nk, qk, rk]);
  return {
    notes: stored[nk] || '',
    question: stored[qk] || '',
    reference: stored[rk] || '',
  };
}

// Empty text removes the key, so storage only holds fields the grader filled in.
function gsaSaveText(key, text) {
  return text ? gsaStorageSet({ [key]: text }) : chrome.storage.local.remove(key);
}

function gsaModelById(providerConfig, id) {
  return providerConfig?.models?.find(m => m.id === id) || null;
}

function gsaPanelModelSelection(config, panelState) {
  const providerConfig = gsaProviderConfig(config);
  const savedModel = panelState.provider === config.provider
    ? gsaModelById(providerConfig, panelState.model)
    : null;
  const profile = savedModel || providerConfig.models[0];
  if (!profile) return { model: '', thinking: 'off' };
  const thinking = savedModel && gsaThinkingLevels(profile).includes(panelState.thinking)
    ? panelState.thinking
    : profile.thinking.default;
  return { model: profile.id, thinking };
}

function gsaThinkingLevels(profile) {
  return Array.isArray(profile?.thinking?.levels) ? profile.thinking.levels : [];
}

// The model's enabled levels, in canonical order.
function gsaThinkingOptions(profile) {
  const allowed = new Set(gsaThinkingLevels(profile));
  return GSA_THINKING_LEVELS
    .filter(value => allowed.has(value))
    .map(value => ({ value, label: GSA_THINKING_LABELS[value] }));
}

function gsaNormalizeApiBase(url) {
  let s = String(url).trim();
  s = s.replace(/\/chat\/completions\/?$/i, '');
  if (!s.endsWith('/')) s += '/';
  return s;
}

function gsaChatUrl(apiUrl) {
  return new URL('chat/completions', gsaNormalizeApiBase(apiUrl)).href;
}

function gsaModelsUrl(apiUrl) {
  return new URL('models', gsaNormalizeApiBase(apiUrl)).href;
}

function gsaThinkingRequest(profile, level, budgetTokens) {
  const allowed = gsaThinkingLevels(profile);
  if (!allowed.includes(level)) {
    throw new Error(`Thinking level ${level} is not enabled for model ${profile?.id || '(unknown)'}`);
  }
  const enabled = level !== 'off';
  const effortLevels = ['low', 'medium', 'high', 'xhigh', 'max'];
  const mode = profile?.thinking?.mode === 'toggle' ? 'toggle' : 'effort';
  return {
    level,
    enabled,
    effort: mode === 'effort' && enabled && effortLevels.includes(level) ? level : null,
    budgetTokens: enabled && budgetTokens != null && budgetTokens !== ''
      ? Number(budgetTokens)
      : null,
  };
}
