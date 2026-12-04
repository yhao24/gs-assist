'use strict';
(function () {
const escHtml = gsaEscHtml;
const { exportDoc, planDoc, operationLabel, applyPlans, dumpYaml, parseYaml } = gsaRubricEdit;

function parsePageProps(doc) {
  const host = doc.querySelector('[data-react-class="AssignmentRubric"]');
  if (!host) throw new Error('Not on a Gradescope Create Rubric page');
  return JSON.parse(host.getAttribute('data-react-props'));
}

function flattenQuestions(nodes) {
  return nodes.flatMap(q => [q, ...flattenQuestions(q.children || [])]);
}

function pageFromProps(props) {
  const match = location.pathname.match(/^\/courses\/(\d+)\/assignments\/(\d+)\/rubric\/edit/);
  if (!match) throw new Error('Cannot parse course and assignment from URL');
  if (!Array.isArray(props.rubric_items) || !Array.isArray(props.rubric_item_groups)) throw new Error('Complete rubric data is missing');
  return {
    courseId: Number(match[1]), assignmentId: Number(match[2]),
    assignmentTitle: props.assignment.title, gradescopeUrl: location.origin + location.pathname,
    leaves: flattenQuestions(props.questions).filter(q => !q.children?.length).map(q => ({
      id: q.id, outline_key: 'Q' + q.full_index, title: q.title, points: Number(q.weight),
      settings: { scoring: q.scoring_type, ceiling: q.ceiling, floor: q.floor },
      entries: gsaRubricRefs.buildIndex(
        props.rubric_items.filter(item => item.question_id === q.id),
        props.rubric_item_groups.filter(group => group.question_id === q.id), q,
      ).entries,
      urls: props.urls.question_urls[q.id],
    })),
  };
}

async function fetchLivePageState() {
  const response = await fetch(location.href, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new Error('Refresh rubric failed: ' + response.status);
  return pageFromProps(parsePageProps(new DOMParser().parseFromString(await response.text(), 'text/html')));
}

async function gsFetch(url, method, body) {
  if (!url) throw new Error('Rubric operation URL is missing');
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content;
  if (!csrf) throw new Error('csrf-token meta tag missing');
  const response = await fetch(url, {
    method, credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(method + ' ' + url + ' → ' + response.status + ': ' + (await response.text()).slice(0, 240));
  if (response.status === 204 || !response.headers.get('content-type')?.includes('application/json')) return null;
  return response.json();
}

const RUBRIC_PANEL_CSS = `
.ta {
  width: 100%; min-height: 110px; margin-top: 8px; background: #313244; color: #cdd6f4;
  border: 1px solid #45475a; border-radius: 6px; padding: 6px 8px; font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; resize: vertical;
}
.ta:focus { outline: none; border-color: #89b4fa; }
.preview { margin-top: 8px; background: #181825; border-radius: 6px; padding: 8px;
  font-size: 12px; max-height: 280px; overflow-y: auto; white-space: pre-wrap; word-break: break-word; }
.preview:empty { display: none; }
.q { margin-top: 6px; padding-top: 6px; border-top: 1px solid #313244; }
.q:first-child { margin-top: 0; padding-top: 0; border-top: none; }
#file-in { display: none; }
`;


function downloadText(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/yaml;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderPlan(plans) {
  let html = '';
  const unchanged = plans.filter(plan => !plan.ops.length).length;
  if (unchanged) html += '<div class="ok">' + unchanged + ' unchanged</div>';
  for (const plan of plans.filter(plan => plan.ops.length)) {
    html += '<div class="q"><strong>' + escHtml(plan.label) + '</strong>';
    for (const op of plan.ops) html += '<div>' + escHtml(operationLabel(op)) + '</div>';
    html += '</div>';
  }
  if (plans.some(plan => plan.ops.some(op => op.kind.startsWith('delete-')))) {
    html += '<div class="warn">Deleting rubric items removes their grading associations. Weight and selection-rule edits can change existing scores.</div>';
  }
  return html;
}

function createPanel() {
  const { shadow } = gsaMountPanel({
    hostId: 'gsa-rubric-host', extraCss: RUBRIC_PANEL_CSS,
    bodyHtml: `
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="export-btn" title="Download the live rubric as YAML and load it here">Download YAML</button>
        <button type="button" class="btn btn-secondary" id="open-btn">Open YAML</button>
      </div>
      <input id="file-in" type="file" accept=".yaml,.yml,text/yaml,text/plain">
      <textarea class="ta" id="yaml-in" placeholder="Paste edited YAML or open a file. The changes preview here before Apply."></textarea>
      <div class="preview" id="preview"></div>
      <div class="actions">
        <button type="button" class="btn btn-primary" id="apply-btn" disabled>Apply</button>
        <button type="button" class="btn btn-secondary" id="clear-btn">Clear</button>
      </div>
      <div class="status" id="status"></div>`,
  });
  const get = id => shadow.getElementById(id);
  const preview = get('preview'), status = get('status'), yamlIn = get('yaml-in');
  const applyBtn = get('apply-btn'), exportBtn = get('export-btn'), fileIn = get('file-in');
  let pending = null, dryTimer = null, revision = 0, applying = false;

  function setStatus(message, ok = false) {
    status.className = 'status' + (ok ? ' ok' : '');
    status.textContent = message;
  }
  function invalidate() {
    revision += 1;
    pending = null;
    applyBtn.disabled = true;
  }
  async function runPreview() {
    if (applying) return;
    invalidate();
    const thisRevision = revision;
    const text = yamlIn.value;
    if (!text.trim()) { preview.innerHTML = ''; setStatus(''); return; }
    try {
      setStatus('Reading live rubric…');
      const page = await fetchLivePageState();
      if (thisRevision !== revision || applying) return;
      const doc = parseYaml(text);
      const plans = planDoc(page, doc);
      preview.innerHTML = renderPlan(plans);
      const count = plans.filter(plan => plan.ops.length).length;
      if (!count) { setStatus('All questions match YAML. Nothing to apply.', true); return; }
      pending = doc;
      applyBtn.disabled = false;
      setStatus(count + ' question(s) to update. Review the operations, then Apply.', true);
    } catch (err) {
      if (thisRevision !== revision) return;
      preview.innerHTML = '<div class="err">' + escHtml(err.message) + '</div>';
      setStatus('Preview failed.');
    }
  }
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const page = await fetchLivePageState();
      yamlIn.value = dumpYaml(exportDoc(page));
      const slug = String(page.assignmentTitle).replace(/[^\w.-]+/g, '_');
      downloadText('rubric-' + slug + '-' + page.assignmentId + '.yaml', yamlIn.value);
      await runPreview();
    } catch (err) { invalidate(); preview.innerHTML = '<div class="err">' + escHtml(err.message) + '</div>'; }
    finally { exportBtn.disabled = false; }
  });
  get('open-btn').addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', () => {
    const file = fileIn.files[0];
    if (!file) return;
    invalidate();
    const reader = new FileReader();
    reader.onload = () => { yamlIn.value = String(reader.result); runPreview(); };
    reader.readAsText(file);
  });
  yamlIn.addEventListener('input', () => {
    invalidate();
    clearTimeout(dryTimer);
    dryTimer = setTimeout(runPreview, 400);
  });
  get('clear-btn').addEventListener('click', () => {
    if (applying) return;
    invalidate();
    clearTimeout(dryTimer);
    yamlIn.value = '';
    fileIn.value = '';
    preview.innerHTML = '';
    setStatus('');
  });
  applyBtn.addEventListener('click', async () => {
    if (!pending || applying) return;
    const doc = pending;
    applying = true;
    invalidate();
    clearTimeout(dryTimer);
    yamlIn.readOnly = true;
    exportBtn.disabled = get('open-btn').disabled = get('clear-btn').disabled = true;
    try {
      setStatus('Refreshing live rubric…');
      const plans = planDoc(await fetchLivePageState(), doc);
      preview.innerHTML = renderPlan(plans);
      if (!plans.some(plan => plan.ops.length)) { setStatus('Live rubric matches YAML.', true); return; }
      await applyPlans(plans, gsFetch, fetchLivePageState, message => setStatus(message));
      setStatus('Saved and verified. Reloading…', true);
      location.reload();
    } catch (err) {
      console.error('[GS Assist] Apply rubric', err);
      preview.insertAdjacentHTML('afterbegin', '<pre class="err">' + escHtml(err.message) + '</pre>');
      setStatus('Write stopped. Reload the rubric and review before applying again.');
    } finally {
      applying = false;
      yamlIn.readOnly = false;
      exportBtn.disabled = get('open-btn').disabled = get('clear-btn').disabled = false;
    }
  });
}
createPanel();
})();
