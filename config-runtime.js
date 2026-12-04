'use strict';

async function gsaLoadDefaults() {
  const resp = await fetch(chrome.runtime.getURL('config.default.json'));
  if (!resp.ok) throw new Error(`Failed to load config.default.json: ${resp.status}`);
  return resp.json();
}

function gsaConfigError(message) {
  return new Error(`${message} Use Reset to defaults.`);
}

function gsaValidateModelProfile(model) {
  if (!model || typeof model !== 'object' || Array.isArray(model)) {
    throw gsaConfigError('Model profile must be an object.');
  }
  if (typeof model.id !== 'string' || !model.id.trim()) {
    throw gsaConfigError('Every model needs a non-empty id.');
  }
  if (typeof model.label !== 'string' || !model.label.trim()) {
    throw gsaConfigError(`Model ${model.id || '(empty)'} needs a non-empty label.`);
  }
  const thinking = model.thinking;
  if (!thinking || !['toggle', 'effort'].includes(thinking.mode)) {
    throw gsaConfigError(`Model ${model.id} needs thinking.mode toggle or effort.`);
  }
  if (!Array.isArray(thinking.levels) || !thinking.levels.length) {
    throw gsaConfigError(`Model ${model.id} needs at least one thinking level.`);
  }
  const seen = new Set();
  for (const level of thinking.levels) {
    if (!GSA_THINKING_LEVELS.includes(level) || seen.has(level)) {
      throw gsaConfigError(`Model ${model.id} has an invalid thinking level.`);
    }
    seen.add(level);
  }
  if (thinking.mode === 'toggle' && thinking.levels.some(level => !['off', 'on'].includes(level))) {
    throw gsaConfigError(`Toggle model ${model.id} can only enable off and on thinking levels.`);
  }
  if (!seen.has('off')) {
    throw gsaConfigError(`Model ${model.id} must include the off thinking level.`);
  }
  if (!seen.has(thinking.default)) {
    throw gsaConfigError(`Model ${model.id} has a default thinking level outside its levels.`);
  }
}

function gsaNormalizeProviderUrl(provider, apiUrl) {
  const def = gsaProviderDefinition(provider);
  let normalized;
  try {
    normalized = gsaNormalizeApiBase(apiUrl);
    const parsed = new URL(normalized);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
  } catch {
    throw gsaConfigError(`${def.label} API base is not a valid HTTP(S) URL.`);
  }
  if (!def.apiUrlEditable && normalized !== def.apiUrl) {
    throw gsaConfigError(`${def.label} API base must be ${def.apiUrl}`);
  }
  return normalized;
}

function gsaValidateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw gsaConfigError('Saved GS Assist config is not an object.');
  }
  if (!GSA_PROVIDER_IDS.includes(config.provider)) {
    throw gsaConfigError(`Unknown provider: ${config.provider || '(empty)'}.`);
  }
  if (typeof config.temperature !== 'number' || !Number.isFinite(config.temperature)) {
    throw gsaConfigError('Temperature must be a number.');
  }
  if (typeof config.max_tokens !== 'number' || !Number.isInteger(config.max_tokens) || config.max_tokens < 1) {
    throw gsaConfigError('Max tokens must be a positive integer.');
  }
  if (typeof config.system_prompt !== 'string') {
    throw gsaConfigError('System prompt must be a string.');
  }
  if (typeof config.comment_prompt !== 'string') {
    throw gsaConfigError('Comment prompt must be a string.');
  }
  if (config.thinking_budget_tokens != null && (
    !Number.isInteger(config.thinking_budget_tokens) || config.thinking_budget_tokens < 1
  )) {
    throw gsaConfigError('Thinking budget must be a positive integer or empty.');
  }
  if (!config.providers || typeof config.providers !== 'object' || Array.isArray(config.providers)) {
    throw gsaConfigError('Provider configs are missing.');
  }

  for (const provider of GSA_PROVIDER_IDS) {
    const providerConfig = config.providers[provider];
    const def = gsaProviderDefinition(provider);
    if (!providerConfig || typeof providerConfig !== 'object' || Array.isArray(providerConfig)) {
      throw gsaConfigError(`${def.label} config is missing.`);
    }
    providerConfig.api_url = gsaNormalizeProviderUrl(provider, providerConfig.api_url);
    if (typeof providerConfig.api_key !== 'string') {
      throw gsaConfigError(`${def.label} API key must be a string.`);
    }
    if (!Array.isArray(providerConfig.models)) {
      throw gsaConfigError(`${def.label} models must be an array.`);
    }
    const ids = new Set();
    for (const model of providerConfig.models) {
      gsaValidateModelProfile(model);
      if (ids.has(model.id)) throw gsaConfigError(`Duplicate model id in ${def.label}: ${model.id}`);
      ids.add(model.id);
    }
  }
  return config;
}

const GSA_CONFIG_FIELDS = ['provider', 'temperature', 'max_tokens', 'thinking_budget_tokens', 'system_prompt', 'comment_prompt'];
const GSA_PROVIDER_FIELDS = ['api_url', 'api_key', 'models'];

function gsaSameValue(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Storage holds only the fields the user changed, field by field, so a field
// left at its default follows later versions of config.default.json.
function gsaMergeConfig(defaults, overrides = {}) {
  const config = structuredClone(defaults);
  for (const field of GSA_CONFIG_FIELDS) {
    if (field in overrides) config[field] = structuredClone(overrides[field]);
  }
  for (const provider of GSA_PROVIDER_IDS) {
    const changed = overrides.providers?.[provider] ?? {};
    for (const field of GSA_PROVIDER_FIELDS) {
      if (field in changed) config.providers[provider][field] = structuredClone(changed[field]);
    }
  }
  return config;
}

function gsaConfigOverrides(defaults, config) {
  const overrides = {};
  for (const field of GSA_CONFIG_FIELDS) {
    if (!gsaSameValue(config[field], defaults[field])) overrides[field] = config[field];
  }
  for (const provider of GSA_PROVIDER_IDS) {
    const changed = {};
    for (const field of GSA_PROVIDER_FIELDS) {
      const value = config.providers[provider][field];
      if (!gsaSameValue(value, defaults.providers[provider][field])) changed[field] = value;
    }
    if (Object.keys(changed).length) (overrides.providers ??= {})[provider] = changed;
  }
  return overrides;
}

async function gsaLoadConfig() {
  const overrides = (await gsaStorageGet(GSA_STORAGE_KEY))[GSA_STORAGE_KEY];
  return gsaValidateConfig(gsaMergeConfig(await gsaLoadDefaults(), overrides));
}

async function gsaSaveConfig(config) {
  const valid = gsaValidateConfig(structuredClone(config));
  await gsaStorageSet({ [GSA_STORAGE_KEY]: gsaConfigOverrides(await gsaLoadDefaults(), valid) });
}

// The defaults with each provider's key and address carried over from config.
function gsaResetConfig(defaults, config) {
  const reset = structuredClone(defaults);
  for (const provider of GSA_PROVIDER_IDS) {
    reset.providers[provider].api_key = config.providers[provider].api_key;
    reset.providers[provider].api_url = config.providers[provider].api_url;
  }
  return reset;
}

// Pages get the config without keys; api_key_set tells them whether one is saved.
function gsaSanitizeConfig(config) {
  const out = structuredClone(config);
  for (const provider of GSA_PROVIDER_IDS) {
    out.providers[provider].api_key_set = !!out.providers[provider].api_key.trim();
    delete out.providers[provider].api_key;
  }
  return out;
}

function gsaValidateProviderRequest(provider, apiUrl, apiKey) {
  const def = gsaProviderDefinition(provider);
  const normalized = gsaNormalizeProviderUrl(provider, apiUrl);
  const normalizedKey = String(apiKey || '').trim();
  if (def.apiKeyRequired && !normalizedKey) {
    throw new Error(`${def.label} API key is required.`);
  }
  return { apiUrl: normalized, apiKey: normalizedKey };
}
