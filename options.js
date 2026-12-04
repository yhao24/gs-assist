'use strict';

const providerEl = document.getElementById('provider');
const apiBaseRow = document.getElementById('api-base-row');
const apiUrlEl = document.getElementById('api_url');
const apiKeyEl = document.getElementById('api_key');
const modelsEl = document.getElementById('models');
const statusEl = document.getElementById('status');
const checkOut = document.getElementById('check-out');
const budgetEl = document.getElementById('budget');

let workingConfig = null;

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function setStatus(text, ok) {
  statusEl.className = 'status ' + (ok ? 'ok' : 'err');
  statusEl.textContent = text || '';
}

function providerConfig() {
  return workingConfig.providers[providerEl.value];
}

// Levels each thinking control can send, and the ones a new model starts with.
const MODE_LEVELS = {
  toggle: ['off', 'on'],
  effort: ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
};
const STARTER_THINKING = {
  toggle: { mode: 'toggle', levels: ['off', 'on'], default: 'on' },
  effort: { mode: 'effort', levels: ['off', 'low', 'medium', 'high'], default: 'medium' },
};

// llama.cpp switches thinking with enable_thinking; hosted APIs take an effort level.
function newModel(id = '') {
  const mode = providerEl.value === 'llama_cpp' ? 'toggle' : 'effort';
  return { id, label: id, thinking: structuredClone(STARTER_THINKING[mode]) };
}

function modelRow(model) {
  const thinking = model.thinking || {};
  const mode = thinking.mode === 'toggle' ? 'toggle' : 'effort';
  const levels = new Set(Array.isArray(thinking.levels) ? thinking.levels : GSA_THINKING_LEVELS);
  const defaultLevel = levels.has(thinking.default) ? thinking.default : [...levels][0];
  const wrap = document.createElement('div');
  wrap.className = 'model';
  wrap.innerHTML = `
    <div class="row">
      <label>Model id
        <input class="mid" type="text" spellcheck="false" value="">
      </label>
      <label>Label
        <input class="mlabel" type="text" value="">
      </label>
      <label>Thinking control
        <select class="mkind">
          <option value="effort">effort</option>
          <option value="toggle">toggle</option>
        </select>
      </label>
      <label>Default level
        <select class="mdefault"></select>
      </label>
      <button class="danger mremove" type="button">Remove</button>
    </div>
    <div class="levels"><span class="levels-label muted">Levels:</span></div>`;
  wrap.querySelector('.mid').value = model.id || '';
  wrap.querySelector('.mlabel').value = model.label || '';
  wrap.querySelector('.mkind').value = mode;

  const levelsEl = wrap.querySelector('.levels');
  for (const level of GSA_THINKING_LEVELS) {
    const label = document.createElement('label');
    label.className = 'level';
    label.innerHTML = `<input class="mlevel" type="checkbox" value="${level}">`
      + `${GSA_THINKING_LABELS[level] || level}`;
    const checkbox = label.querySelector('input');
    checkbox.checked = levels.has(level);
    levelsEl.appendChild(label);
  }

  const defSel = wrap.querySelector('.mdefault');
  function fillDefault(currentDef) {
    const selected = [...wrap.querySelectorAll('.mlevel:checked')].map(el => el.value);
    defSel.innerHTML = selected.map(v => `<option value="${v}">${GSA_THINKING_LABELS[v] || v}</option>`).join('');
    defSel.value = selected.includes(currentDef) ? currentDef : (selected[0] || '');
  }
  // Only the levels the selected control can send are shown and kept.
  function syncMode(currentDef) {
    const allowed = MODE_LEVELS[wrap.querySelector('.mkind').value];
    wrap.querySelectorAll('.mlevel').forEach(el => {
      const shown = allowed.includes(el.value);
      el.closest('label').style.display = shown ? '' : 'none';
      if (!shown) el.checked = false;
    });
    fillDefault(currentDef);
  }
  syncMode(defaultLevel);
  wrap.querySelectorAll('.mlevel').forEach(el => {
    el.addEventListener('change', () => fillDefault(defSel.value));
  });
  wrap.querySelector('.mkind').addEventListener('change', () => {
    const starter = STARTER_THINKING[wrap.querySelector('.mkind').value];
    wrap.querySelectorAll('.mlevel').forEach(el => { el.checked = starter.levels.includes(el.value); });
    syncMode(starter.default);
  });
  wrap.querySelector('.mremove').addEventListener('click', () => wrap.remove());
  return wrap;
}

function readModels() {
  return [...modelsEl.querySelectorAll('.model')].map(row => ({
    id: row.querySelector('.mid').value.trim(),
    label: row.querySelector('.mlabel').value.trim(),
    thinking: {
      mode: row.querySelector('.mkind').value,
      levels: [...row.querySelectorAll('.mlevel:checked')].map(el => el.value),
      default: row.querySelector('.mdefault').value,
    },
  }));
}

function captureProviderForm(provider = providerEl.value) {
  if (!workingConfig || !provider) return;
  const cfg = workingConfig.providers[provider];
  cfg.api_url = gsaNormalizeApiBase(apiUrlEl.value);
  cfg.api_key = apiKeyEl.value;
  cfg.models = readModels();
}

function fillProviderForm() {
  const provider = providerEl.value;
  const cfg = providerConfig();
  const def = gsaProviderDefinition(provider);
  apiBaseRow.hidden = !def.apiUrlEditable;
  apiUrlEl.value = cfg.api_url;
  apiUrlEl.readOnly = !def.apiUrlEditable;
  apiUrlEl.placeholder = def.apiUrlEditable ? 'http://host:port/v1/' : def.apiUrl;
  apiKeyEl.value = cfg.api_key;
  apiKeyEl.required = def.apiKeyRequired;
  apiKeyEl.placeholder = def.apiKeyRequired ? 'Required' : 'Optional for llama.cpp';
  budgetEl.disabled = !def.supportsThinkingBudget;
  budgetEl.title = def.supportsThinkingBudget ? '' : 'DeepSeek does not expose token budget control.';
  document.getElementById('models-provider').textContent = def.label;
  modelsEl.replaceChildren();
  for (const model of cfg.models) modelsEl.appendChild(modelRow(model));
  checkOut.hidden = true;
}

function fillForm(config) {
  workingConfig = structuredClone(config);
  providerEl.innerHTML = GSA_PROVIDER_IDS.map(id => {
    const def = gsaProviderDefinition(id);
    return `<option value="${id}">${escHtml(def.label)}</option>`;
  }).join('');
  providerEl.value = workingConfig.provider;
  document.getElementById('temperature').value = workingConfig.temperature;
  document.getElementById('max_tokens').value = workingConfig.max_tokens;
  document.getElementById('system_prompt').value = workingConfig.system_prompt;
  document.getElementById('comment_prompt').value = workingConfig.comment_prompt;
  budgetEl.value = workingConfig.thinking_budget_tokens == null
    ? ''
    : String(workingConfig.thinking_budget_tokens);
  fillProviderForm();
}

function readForm() {
  captureProviderForm();
  workingConfig.provider = providerEl.value;
  workingConfig.temperature = Number(document.getElementById('temperature').value);
  workingConfig.max_tokens = Math.round(Number(document.getElementById('max_tokens').value));
  workingConfig.system_prompt = document.getElementById('system_prompt').value;
  workingConfig.comment_prompt = document.getElementById('comment_prompt').value;
  const budgetRaw = budgetEl.value.trim();
  workingConfig.thinking_budget_tokens = budgetRaw === '' ? null : Number(budgetRaw);
  return structuredClone(workingConfig);
}

// The llama.cpp base is user-chosen, so its origin is an optional host permission
// granted from the click that saves or checks it.
async function grantLlamaOrigin(config) {
  const origin = new URL(config.providers.llama_cpp.api_url).origin;
  if (!await chrome.permissions.request({ origins: [`${origin}/*`] })) {
    throw new Error(`GS Assist needs access to ${origin} to reach llama.cpp.`);
  }
}

function renderModelCheck(label, configured, availableIds) {
  const available = new Set(availableIds);
  const configuredIds = new Set(configured.map(model => model.id));
  const unlisted = availableIds.filter(id => !configuredIds.has(id));
  let html = '';
  if (configured.length) {
    html += '<table><thead><tr><th>Label</th><th>Id</th><th>Status</th></tr></thead><tbody>'
      + configured.map(model => {
        const state = available.has(model.id) ? 'available' : 'missing';
        return `<tr>
            <td>${escHtml(model.label || model.id)}</td>
            <td><code>${escHtml(model.id)}</code></td>
            <td class="${state}">${state === 'available' ? 'available' : 'not found'}</td>
          </tr>`;
      }).join('')
      + '</tbody></table>';
  }
  if (unlisted.length) {
    html += `<details class="unlisted"${unlisted.length <= 10 ? ' open' : ''}>`
      + `<summary>${unlisted.length} more on ${escHtml(label)}</summary>`
      + unlisted.map(id => `<div class="unlisted-row"><code>${escHtml(id)}</code>`
        + `<button class="secondary add-unlisted" type="button" data-id="${escHtml(id)}">Add</button></div>`).join('')
      + '</details>';
  }
  checkOut.innerHTML = html;
  checkOut.hidden = !html;
  const missing = configured.filter(model => !available.has(model.id)).map(model => model.id);
  if (missing.length) setStatus('Not found: ' + missing.join(', '), false);
  else if (configured.length) setStatus('All configured ids are available.', true);
  else if (unlisted.length) setStatus('Add the models you want to use, then Save.', true);
  else setStatus(`${label} reports no models.`, false);
}

async function checkCurrentModels() {
  try {
    const draft = readForm();
    const provider = draft.provider;
    const cfg = draft.providers[provider];
    const request = gsaValidateProviderRequest(provider, cfg.api_url, cfg.api_key);
    if (provider === 'llama_cpp') await grantLlamaOrigin(draft);
    const def = gsaProviderDefinition(provider);
    setStatus(`Checking ${def.label} /models…`, true);
    checkOut.hidden = true;
    const resp = await chrome.runtime.sendMessage({
      type: 'checkModels',
      provider,
      apiUrl: request.apiUrl,
      apiKey: request.apiKey,
    });
    if (!resp?.ok) throw new Error(resp?.error || 'Check failed');
    renderModelCheck(def.label, cfg.models, resp.models.map(model => model.id));
  } catch (err) {
    setStatus(err.message, false);
  }
}

checkOut.addEventListener('click', ev => {
  const button = ev.target.closest('.add-unlisted');
  if (!button) return;
  modelsEl.appendChild(modelRow(newModel(button.dataset.id)));
  button.disabled = true;
  button.textContent = 'Added';
});

providerEl.addEventListener('change', () => {
  captureProviderForm(workingConfig.provider);
  workingConfig.provider = providerEl.value;
  fillProviderForm();
  setStatus(`Editing ${gsaProviderDefinition(providerEl.value).label}.`, true);
});

document.getElementById('add-model').addEventListener('click', () => {
  modelsEl.appendChild(modelRow(newModel()));
});

document.getElementById('save').addEventListener('click', async () => {
  try {
    const config = gsaValidateConfig(readForm());
    if (config.provider === 'llama_cpp') await grantLlamaOrigin(config);
    await gsaSaveConfig(config);
    workingConfig = config;
    setStatus('Saved.', true);
  } catch (err) {
    setStatus(err.message, false);
  }
});

document.getElementById('reset').addEventListener('click', async () => {
  if (!confirm('Reset prompts, models and options to the defaults?\nAPI keys and the llama.cpp address are kept.')) return;
  try {
    const config = gsaResetConfig(await gsaLoadDefaults(), readForm());
    await gsaSaveConfig(config);
    fillForm(config);
    setStatus('Restored defaults. API keys and addresses were kept.', true);
  } catch (err) {
    setStatus(err.message, false);
  }
});

document.getElementById('check').addEventListener('click', checkCurrentModels);

gsaLoadConfig().then(fillForm).catch(err => setStatus(err.message, false));
