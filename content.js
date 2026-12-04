'use strict';
(function () {

const escHtml = gsaEscHtml;
const { buildContextText, copyRubricText } = gsaContext;
const {
  decisionToJson,
  canonicalDecisionJson,
  sameDecision,
  sameComment,
  hasDecision,
  normalizePoints,
} = gsaGradeContract;
const newSessionId = () => crypto.randomUUID();

function parseGraderProps(doc) {
  const el = doc.querySelector('[data-react-class="SubmissionGrader"]');
  if (!el) throw new Error('Not on a Gradescope Grade page');
  const raw = el.getAttribute('data-react-props');
  if (!raw) throw new Error('SubmissionGrader data-react-props missing');
  return JSON.parse(raw);
}

async function fetchLiveProps() {
  const resp = await fetch(location.href, { credentials: 'same-origin', cache: 'no-store' });
  if (!resp.ok) throw new Error(`Refresh page state failed: ${resp.status}`);
  const html = await resp.text();
  return parseGraderProps(new DOMParser().parseFromString(html, 'text/html'));
}

function questionIdFromUrl() {
  const m = location.pathname.match(/\/questions\/(\d+)\//);
  if (!m) throw new Error('Cannot parse question id from URL');
  return Number(m[1]);
}

function navKeyFromUrl() {
  const m = location.pathname.match(/\/questions\/(\d+)\/submissions\/(\d+)\//);
  return m ? `${m[1]}:${m[2]}` : null;
}

function rubricSignatureFromProps(props) {
  return gsaRubricRefs.buildIndex(props.rubric_items, props.rubric_item_groups, props.question).signature;
}

async function readPageGrade() {
  const props = await fetchLiveProps();
  return (await gsaGradescope.readSnapshot({ rubricSignature: rubricSignatureFromProps(props) })).grade;
}

function resolveDecisionFromModel(data, rubricItems) {
  const states = gsaRubricRefs.resolveRubricStates(data.rubric, rubricItems);
  return {
    ...states,
    point_adjustment: data.point_adjustment,
    grading_reason: data.grading_reason,
    comment: typeof data.comment === 'string' ? data.comment : '',
  };
}

const GRADE_PANEL_CSS = `
.config-grid {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center; column-gap: 8px; row-gap: 8px; margin-top: 8px;
}
.config-label { color: #a6adc8; font-size: 13px; }
.config-grid select { min-width: 0; width: 100%; margin: 0; }
.config-switch { display: flex; align-items: center; gap: 6px; color: #a6adc8; font-size: 13px; white-space: nowrap; }
.config-switch input { width: auto; margin: 0; }
.actions .btn-rubric { flex: 0 0 72px; }
.actions .btn-ask { flex: 0 0 72px; }
.actions .btn-grade { flex: 1; }
.btn-ask[aria-pressed="true"] { border-color: var(--gsa-accent); color: var(--gsa-accent); }
.setup {
  display: flex; align-items: center; gap: 8px; margin-top: 8px; padding: 8px;
  background: #3a3426; color: #f9e2af; border-radius: 6px; font-size: 12px;
}
.setup .btn { margin-left: auto; flex: 0 0 auto; }
#gsa-notes { height: calc(1.45em * 2 + 10px); min-height: calc(1.45em * 2 + 10px); resize: vertical; }
#gsa-question { height: calc(1.45em * 4 + 10px); min-height: calc(1.45em * 3 + 10px); resize: vertical; }
#gsa-ref { height: calc(1.45em * 3 + 10px); min-height: calc(1.45em * 2 + 10px); resize: vertical; }
#gsa-ask-input { height: calc(1.45em * 3 + 10px); min-height: calc(1.45em * 2 + 10px); resize: vertical; }
.grading-notes-label { color: #a6adc8; font-size: 12px; margin-top: 6px; }
.grading-notes-body { max-height: none; margin-top: 4px; font-size: 12px; }
.reason-lines { display: flex; flex-direction: column; gap: 4px; }
.reason-line { display: flex; align-items: flex-start; gap: 6px; white-space: pre-wrap; word-break: break-word; }
.reason-badge { flex: 0 0 auto; min-width: 28px; padding: 1px 5px; border-radius: 4px; font-size: 11px; line-height: 1.35; text-align: center; }
.reason-badge.on { background: #a6e3a1; color: #1e1e2e; }
.reason-badge.off { background: #f38ba8; color: #1e1e2e; }
.reason-phrase { min-width: 0; }
.drawer { margin-top: 8px; }
.drawer > summary {
  display: flex; align-items: center; gap: 4px;
  cursor: pointer; color: #a6adc8; font-size: 12px; list-style: none;
}
.drawer > summary::-webkit-details-marker { display: none; }
.drawer > summary::before { content: '▸ '; }
.drawer[open] > summary::before { content: '▾ '; }
.summary-actions { display: flex; gap: 4px; margin-left: auto; }
.pages-drawer { position: relative; }
.pages-drawer > summary { padding-right: 76px; }
.pages-drawer > .summary-actions { position: absolute; top: 0; right: 0; }
.btn-mini { padding: 2px 6px; font-size: 11px; line-height: 1.25; }
.sticky-actions {
  position: sticky; top: -10px; z-index: 5; margin: -10px -12px 0;
  padding: 10px 12px 8px; background: var(--gsa-bg);
}
.pages { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.files { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
.file-row { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12px; }
.file-row input { flex: 0 0 auto; width: auto; margin: 0; }
.file-name { min-width: 0; overflow-wrap: anywhere; }
.file-unused { color: #a6adc8; }
.page {
  position: relative; width: 72px; height: 72px;
}
.page-toggle {
  display: block; width: 72px; height: 72px; padding: 0; border: 3px solid transparent;
  background: transparent; border-radius: 6px; cursor: pointer; touch-action: none;
  user-select: none; overflow: hidden;
}
.page-toggle:hover { border-color: #74c7ec; }
.page-toggle.selected {
  border-color: var(--gsa-accent, #89b4fa);
  box-shadow: 0 0 0 1px rgba(205, 214, 244, .9), 0 0 8px rgba(137, 180, 250, .7);
}
.page-toggle:focus-visible { outline: 2px solid #f9e2af; outline-offset: 1px; }
.page-toggle img {
  display: block; width: 100%; height: 100%;
  object-fit: cover; border-radius: 4px; background: #111;
}
.page .page-open {
  position: absolute; top: 4px; left: 4px; z-index: 2; width: 22px; height: 22px;
  padding: 3px; border: none; border-radius: 4px;
  background: rgba(17, 17, 27, .48); color: #cdd6f4; cursor: zoom-in;
  opacity: 0; pointer-events: none;
  transition: opacity .12s ease, background-color .12s ease;
}
.page:hover .page-open, .page .page-open:focus-visible {
  opacity: 1; pointer-events: auto;
}
.page .page-open:hover, .page .page-open:focus-visible {
  color: #fff; background: rgba(69, 71, 90, .9);
}
.page .page-open svg { display: block; width: 100%; height: 100%; }
.page .page-label {
  position: absolute; left: 3px; right: 3px; bottom: 3px; z-index: 1;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  direction: rtl; text-align: left;
  background: rgba(17, 17, 27, .84); color: #cdd6f4;
  font-size: 9px; line-height: 1.2; padding: 2px 3px; border-radius: 3px;
}
.page:has(.page-number) .page-label { right: 24px; }
.page .page-number {
  position: absolute; right: 3px; bottom: 3px; z-index: 1;
  background: rgba(17, 17, 27, .84); color: #cdd6f4;
  font-size: 9px; line-height: 1.2; padding: 2px 3px; border-radius: 3px;
}
.ask-log {
  margin-top: 8px; max-height: 180px; overflow-y: auto;
  display: flex; flex-direction: column; gap: 6px;
}
.ask-msg {
  background: var(--gsa-surface, #313244); border-radius: 6px; padding: 6px 8px; font-size: 12px;
  white-space: pre-wrap; word-break: break-word;
}
.ask-msg.user { border-left: 3px solid #89b4fa; }
.ask-msg.assistant { border-left: 3px solid #a6e3a1; }
.ask-actions { display: flex; gap: 8px; margin-top: 8px; }
.ask-actions .btn { flex: 1; }
.stream, .thinkbox {
  background: var(--gsa-surface, #313244); padding: 8px; border-radius: 6px; font-size: 12px;
  white-space: pre-wrap; word-break: break-word; max-height: 160px;
  overflow-y: auto; margin-top: 8px; color: #a6adc8;
}
.details { margin-top: 6px; font-size: 12px; }
.details summary { cursor: pointer; color: var(--gsa-accent, #89b4fa); }
.image-prep { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
.image-prep-item { display: flex; gap: 8px; align-items: flex-start; padding: 6px; background: var(--gsa-surface, #313244); border-radius: 6px; }
.image-prep-item img { flex: 0 0 auto; width: 64px; max-height: 80px; object-fit: contain; background: #111; border-radius: 3px; }
.image-prep-meta { min-width: 0; font-size: 12px; line-height: 1.4; word-break: break-word; }
.conflict { margin-top: 8px; }
.conflict .row {
  display: flex; gap: 6px; align-items: flex-start; margin-top: 6px; font-size: 12px;
}
.conflict .row input { margin-top: 2px; flex: 0 0 auto; }
.conflict .add { color: #a6e3a1; }
.conflict .remove { color: #f38ba8; }
.conflict .chg { color: #cdd6f4; white-space: pre-wrap; word-break: break-word; max-height: 4.8em; overflow-y: auto; }
.loading { text-align: center; padding: 12px; color: #a6adc8; }
.spinner { display: inline-block; width: 18px; height: 18px;
  border: 2px solid #585b70; border-top-color: var(--gsa-accent, #89b4fa);
  border-radius: 50%; animation: spin .7s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
#gsa-preview {
  border: none; padding: 0; margin: auto; background: #1e1e2e; color: #cdd6f4;
  border-radius: 10px; width: max-content; max-width: 96vw; max-height: 96vh;
}
#gsa-preview::backdrop { background: rgba(0, 0, 0, .72); }
.preview-shell {
  position: relative; display: flex; align-items: center; justify-content: center;
  max-width: 96vw; max-height: 96vh;
}
.preview-nav {
  position: absolute; top: 0; bottom: 0; width: 22%; z-index: 2; cursor: pointer;
  background: transparent; border: none; padding: 0;
  outline: none; box-shadow: none; -webkit-tap-highlight-color: transparent;
}
.preview-nav:focus,
.preview-nav:focus-visible { outline: none; }
.preview-nav.prev { left: 0; }
.preview-nav.next { right: 0; }
.preview-nav:disabled { cursor: default; }
.preview-body {
  position: relative; display: flex; align-items: center; justify-content: center;
  width: max-content; max-width: 96vw; max-height: 96vh;
  padding: 10px 10px 48px; text-align: center;
}
.preview-body img {
  max-width: calc(96vw - 40px); max-height: calc(96vh - 80px);
  object-fit: contain; background: #111; border-radius: 4px;
}
.preview-meta {
  position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%);
  z-index: 3;
  background: #313244; color: #cdd6f4;
  display: flex; align-items: center; gap: 14px;
  padding: 4px 12px 4px 6px; border-radius: 6px; font-size: 12px; white-space: nowrap;
}
.preview-check {
  display: flex; align-items: center; gap: 6px; cursor: pointer;
  padding: 3px 8px; border-radius: 4px; background: #45475a; font-weight: 600;
}
.preview-check:has(input:checked) { background: var(--gsa-accent, #89b4fa); color: #1e1e2e; }
.preview-check input { width: auto; margin: 0; }
.preview-selection { color: #cdd6f4; }
.preview-position { color: #bac2de; }
.preview-err { padding: 24px; color: #f38ba8; }
`;

function createPanel() {
  return gsaMountPanel({
    hostId: 'gsa-host',
    extraCss: GRADE_PANEL_CSS,
    bodyHtml: `
      <div class="actions sticky-actions" id="gsa-primary-actions">
        <button class="btn btn-secondary btn-rubric" id="copy-rubric-btn">Rubric</button>
        <button class="btn btn-secondary btn-ask" id="ask-toggle-btn" aria-pressed="false">Ask</button>
        <button class="btn btn-primary btn-grade" id="grade-btn">Grade with AI</button>
      </div>
      <div class="setup" id="gsa-setup" hidden>
        <span id="gsa-setup-text"></span>
        <button type="button" class="btn btn-secondary btn-mini" id="gsa-open-settings">Open Settings</button>
      </div>
      <div id="gsa-ask-panel" hidden>
        <div class="ask-log" id="gsa-ask-log"></div>
        <textarea id="gsa-ask-input" rows="3" placeholder="Ask about this submission, or request a regrade."></textarea>
        <div class="ask-actions">
          <button type="button" class="btn btn-secondary" id="ask-btn">Send</button>
        </div>
      </div>
      <div id="result"></div>
      <details class="drawer pages-drawer" id="gsa-pages-drawer" hidden>
        <summary id="gsa-pages-summary">
          <span id="gsa-pages-summary-text">Pages</span>
        </summary>
        <span class="summary-actions">
          <button type="button" class="btn btn-secondary btn-mini" id="gsa-pages-none">None</button>
          <button type="button" class="btn btn-secondary btn-mini" id="gsa-pages-all">All</button>
        </span>
        <div class="pages" id="gsa-pages"></div>
        <div class="hint" id="gsa-pages-hint"></div>
      </details>
      <details class="drawer" id="gsa-files-drawer" hidden>
        <summary id="gsa-files-summary">Files</summary>
        <div class="files" id="gsa-files"></div>
        <div class="hint" id="gsa-files-hint"></div>
      </details>
      <details class="drawer" id="gsa-question-drawer">
        <summary>Question</summary>
        <textarea id="gsa-question" aria-label="Question" rows="4" placeholder="Original problem text."></textarea>
      </details>
      <details class="drawer" id="gsa-ref-drawer">
        <summary>Reference solution</summary>
        <textarea id="gsa-ref" rows="3" placeholder="Only if the rubric cannot express the target answer."></textarea>
      </details>
      <details class="drawer" id="gsa-notes-drawer">
        <summary>Instructions</summary>
        <textarea id="gsa-notes" aria-label="Instructions" rows="2" placeholder="Shared grading instructions for this assignment."></textarea>
      </details>
      <div class="config-grid" aria-label="Configuration">
        <span class="config-label">Model:</span>
        <select id="gsa-model" aria-label="Model"></select>
        <label class="config-switch" title="Write student comment on Grade and Ask regrade">
          <input type="checkbox" id="gsa-generate-comment" checked>
          Comment
        </label>
        <span class="config-label">Thinking:</span>
        <select id="gsa-think" aria-label="Thinking"></select>
        <label class="config-switch" title="After Grade succeeds, continue to the next ungraded submission">
          <input type="checkbox" id="gsa-full-auto">
          Full auto
        </label>
      </div>
      <dialog id="gsa-preview">
        <div class="preview-shell">
          <button type="button" class="preview-nav prev" id="gsa-preview-prev" tabindex="-1" aria-label="Previous page"></button>
          <button type="button" class="preview-nav next" id="gsa-preview-next" tabindex="-1" aria-label="Next page"></button>
          <div class="preview-body">
            <img id="gsa-preview-img" alt="">
            <div class="preview-err" id="gsa-preview-err" hidden></div>
            <div class="preview-meta">
              <label class="preview-check" title="Space">
                <input type="checkbox" id="gsa-preview-check"> Include for AI
              </label>
              <span id="gsa-preview-info"></span>
            </div>
          </div>
        </div>
      </dialog>`,
  });
}

async function init() {
  const { shadow, panel } = createPanel();
  const modelSel = shadow.getElementById('gsa-model');
  const thinkEl = shadow.getElementById('gsa-think');
  const notesEl = shadow.getElementById('gsa-notes');
  const questionEl = shadow.getElementById('gsa-question');
  const questionDrawer = shadow.getElementById('gsa-question-drawer');
  const refEl = shadow.getElementById('gsa-ref');
  const pagesEl = shadow.getElementById('gsa-pages');
  const pagesHint = shadow.getElementById('gsa-pages-hint');
  const pagesDrawer = shadow.getElementById('gsa-pages-drawer');
  const pagesSummaryText = shadow.getElementById('gsa-pages-summary-text');
  const pagesNoneBtn = shadow.getElementById('gsa-pages-none');
  const pagesAllBtn = shadow.getElementById('gsa-pages-all');
  const filesEl = shadow.getElementById('gsa-files');
  const filesDrawer = shadow.getElementById('gsa-files-drawer');
  const filesSummary = shadow.getElementById('gsa-files-summary');
  const filesHint = shadow.getElementById('gsa-files-hint');
  const copyBtn = shadow.getElementById('copy-rubric-btn');
  const gradeBtn = shadow.getElementById('grade-btn');
  const askToggleBtn = shadow.getElementById('ask-toggle-btn');
  const askPanel = shadow.getElementById('gsa-ask-panel');
  const askLogEl = shadow.getElementById('gsa-ask-log');
  const askInput = shadow.getElementById('gsa-ask-input');
  const askBtn = shadow.getElementById('ask-btn');
  const resultEl = shadow.getElementById('result');
  const hdrStatusEl = shadow.getElementById('gsa-hdr-status');
  const generateCommentEl = shadow.getElementById('gsa-generate-comment');
  const fullAutoEl = shadow.getElementById('gsa-full-auto');
  const previewEl = shadow.getElementById('gsa-preview');
  const previewImg = shadow.getElementById('gsa-preview-img');
  const previewErr = shadow.getElementById('gsa-preview-err');
  const previewInfo = shadow.getElementById('gsa-preview-info');
  const setupEl = shadow.getElementById('gsa-setup');
  const setupText = shadow.getElementById('gsa-setup-text');
  const previewCheck = shadow.getElementById('gsa-preview-check');
  const previewPrev = shadow.getElementById('gsa-preview-prev');
  const previewNext = shadow.getElementById('gsa-preview-next');

  let config;
  try {
    config = await gsaRequestConfig();
  } catch (err) {
    resultEl.innerHTML = `<div class="err">${escHtml(err.message)}</div>`;
    gradeBtn.disabled = true;
    copyBtn.disabled = true;
    askBtn.disabled = true;
    askToggleBtn.disabled = true;
    return;
  }
  let panelState = await gsaLoadPanelState();
  let thinkingLevel = 'off';
  let assignmentId = null;
  let selectedKeys = new Set();
  let selectedFileKeys = new Set();
  let seenKeys = new Set();
  let seenFileKeys = new Set();
  let allPages = [];
  let thumbnailPages = [];
  let allFiles = [];
  let textFiles = [];
  let unusedFiles = [];
  let rasterizedPdfPages = [];
  let evidenceWarnings = [];
  let evidenceLoading = null;
  let pagesLoadId = 0;
  let propsFlight = null;
  let propsSnapshot = null;
  let activePort = null;
  let busyMode = null;
  let runId = 0;
  let saveTimer = null;
  let currentQuestionId = questionIdFromUrl();
  let currentNavKey = navKeyFromUrl();
  let evidenceSessionId = newSessionId();
  let gradeBaseline = null;
  let gradeRubric = null;
  let submissionSession = null;
  let previewIndex = 0;
  let previewOpener = null;
  let selectionDrag = null;
  let selectionRevision = 0;
  let selectionMemoryIdentity = null;
  let selectionSaveTimer = null;
  let completeTheme = false;
  let fullAutoRunning = false;

  function currentProviderConfig() {
    return gsaProviderConfig(config);
  }

  function currentProfile() {
    const providerConfig = currentProviderConfig();
    return gsaModelById(providerConfig, modelSel.value) || providerConfig.models[0] || null;
  }

  function persistPanel() {
    const selection = {
      provider: config.provider,
      model: modelSel.value,
      thinking: thinkingLevel,
      generateComment: !!generateCommentEl.checked,
      fullAuto: !!fullAutoEl.checked,
    };
    panelState = { ...panelState, ...selection };
    gsaPatchPanelState(selection);
  }

  function syncPagesDrawerVisibility() {
    const visible = !!evidenceLoading || allPages.length > 0 || evidenceWarnings.length > 0;
    if (visible && pagesDrawer.hidden) pagesDrawer.open = true;
    pagesDrawer.hidden = !visible;
  }

  function setCompleteTheme(on) {
    completeTheme = !!on;
    panel.classList.toggle('complete', completeTheme);
  }

  function setPanelStatus(text) {
    hdrStatusEl.textContent = text || '';
  }

  function clearWorkerSession(sessionId) {
    if (!sessionId) return;
    chrome.runtime.sendMessage({ type: 'clearSession', sessionId });
  }

  function discardSubmissionSession() {
    if (submissionSession?.sessionId) clearWorkerSession(submissionSession.sessionId);
    submissionSession = null;
  }

  function selectedPageList() {
    return allPages.filter(p => selectedKeys.has(p.key));
  }

  function selectedTextFileList() {
    return textFiles.filter(file => selectedFileKeys.has(file.key));
  }

  function selectedImagePayload() {
    return selectedPageList().map(p => ({
      key: p.key,
      url: p.url,
      label: gsaEvidence.pageLabels(p).display,
    }));
  }

  async function loadSelectionMemory(props) {
    const identity = gsaEvidence.selectionMemoryIdentityFromProps(props);
    selectionMemoryIdentity = identity;
    return identity
      ? gsaLoadEvidenceSelection(identity.assignmentId, identity.assignmentSubmissionId)
      : null;
  }

  function scheduleSelectionMemorySave() {
    clearTimeout(selectionSaveTimer);
    if (!selectionMemoryIdentity) return;
    const identity = { ...selectionMemoryIdentity };
    selectionSaveTimer = setTimeout(() => {
      gsaSaveEvidenceSelection(
        identity.assignmentId,
        identity.assignmentSubmissionId,
        [...selectedKeys],
        [...selectedFileKeys],
      ).catch(err => console.error('[GS Assist] Evidence selection memory save failed:', err));
    }, 300);
  }

  function restoreSelectionMemory(saved, revisionAtStart) {
    if (selectionRevision !== revisionAtStart) return;
    const next = gsaEvidence.restoreStoredSelection(
      saved,
      allPages.map(page => page.key),
      textFiles.map(file => file.key),
    );
    if (!next) return;
    let changed = false;
    if (next.pageKeys != null) {
      selectedKeys = new Set(next.pageKeys);
      changed = true;
    }
    if (next.fileKeys != null) {
      selectedFileKeys = new Set(next.fileKeys);
      changed = true;
    }
    if (changed) {
      paintPages();
      paintFiles();
    }
  }

  function currentEvidenceFingerprint({
    pages = selectedImagePayload(),
    files = selectedTextFileList(),
    rubricSignature = currentRubricSignature(),
  } = {}) {
    return gsaEvidence.contextFingerprint({
      question: questionEl.value,
      notes: notesEl.value,
      reference: refEl.value,
      pages,
      files,
      rubricSignature,
      systemPrompt: config?.system_prompt || '',
      commentPrompt: config.comment_prompt,
    });
  }

  function evidenceWarningText() {
    return evidenceWarnings.map(warning => `${warning.name}: ${warning.reason}`).join('\n');
  }

  function currentRubricSignature() {
    return gradeRubric?.signature || '';
  }

  function invalidateSessionIfPrefixChanged() {
    if (!submissionSession) return;
    const next = currentEvidenceFingerprint();
    if (next !== submissionSession.fingerprint) {
      discardSubmissionSession();
    }
  }

  function renderThinking() {
    const profile = currentProfile();
    if (!profile) {
      thinkEl.innerHTML = '';
      return;
    }
    const options = gsaThinkingOptions(profile);
    const allowed = options.map(o => o.value);
    if (!allowed.includes(thinkingLevel)) thinkingLevel = profile.thinking.default;
    thinkEl.innerHTML = options.map(opt =>
      `<option value="${escHtml(opt.value)}" ${opt.value === thinkingLevel ? 'selected' : ''}>${escHtml(opt.label)}</option>`
    ).join('');
    thinkEl.value = thinkingLevel;
  }

  function fillModels() {
    const providerConfig = currentProviderConfig();
    const models = providerConfig.models;
    const selected = gsaPanelModelSelection(config, panelState);
    modelSel.innerHTML = models.map(m =>
      `<option value="${escHtml(m.id)}">${escHtml(m.label)}</option>`
    ).join('');
    modelSel.value = selected.model;
    thinkingLevel = selected.thinking;
    renderThinking();
    const problem = gsaSetupProblem(config);
    setupEl.hidden = !problem;
    setupText.textContent = problem || '';
    updateActionEnabled();
  }

  async function loadQuestionState() {
    currentQuestionId = questionIdFromUrl();
    if (!assignmentId) return;
    const fields = await gsaLoadQuestionFields(assignmentId, currentQuestionId);
    questionEl.value = fields.question;
    notesEl.value = fields.notes;
    refEl.value = fields.reference;
    questionDrawer.open = !questionEl.value.trim();
  }

  function saveFields() {
    clearTimeout(saveTimer);
    gsaSaveText(gsaQuestionKey(currentQuestionId), questionEl.value);
    gsaSaveText(gsaRefKey(currentQuestionId), refEl.value);
    if (assignmentId) gsaSaveText(gsaNotesKey(assignmentId), notesEl.value);
  }

  function scheduleSaveFields() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveFields();
      invalidateSessionIfPrefixChanged();
    }, 300);
  }
  questionEl.addEventListener('input', scheduleSaveFields);
  notesEl.addEventListener('input', scheduleSaveFields);
  refEl.addEventListener('input', scheduleSaveFields);

  function ingestPages(list) {
    const next = gsaEvidence.reconcileSelection(
      selectedKeys,
      seenKeys,
      list,
      page => page.assigned,
    );
    selectedKeys = next.selected;
    seenKeys = next.seen;
  }

  function ingestFiles(list) {
    const next = gsaEvidence.reconcileSelection(
      selectedFileKeys,
      seenFileKeys,
      list,
      file => file.kind === 'text',
      file => file.kind === 'text',
    );
    selectedFileKeys = next.selected;
    seenFileKeys = next.seen;
  }

  function hasSelectedEvidence() {
    return selectedPageList().length > 0 || selectedTextFileList().length > 0;
  }

  function filesVisible() {
    return textFiles.length > 0 || unusedFiles.length > 0;
  }

  function updateActionEnabled() {
    const n = selectedPageList().length;
    const selectedFileCount = selectedTextFileList().length;
    const canRun = (n > 0 || selectedFileCount > 0) && !gsaSetupProblem(config);
    gradeBtn.disabled = busyMode ? busyMode !== 'grade' : !canRun;
    askBtn.disabled = busyMode ? busyMode !== 'ask' : !canRun;
    askToggleBtn.disabled = askBtn.disabled;
    const thumbKeys = new Set(thumbnailPages.map(p => p.key));
    const extra = selectedPageList().filter(page => !thumbKeys.has(page.key)).length;
    const warningText = evidenceWarningText();
    filesDrawer.hidden = !filesVisible();
    pagesSummaryText.textContent = allPages.length
      ? `Pages (${n}/${allPages.length} selected${extra ? `, ${extra} extra` : ''})`
      : 'Pages';
    if (evidenceLoading) {
      pagesHint.textContent = evidenceLoading;
    } else if (warningText) {
      pagesHint.textContent = warningText;
    } else if (allPages.length === 0 && !filesVisible()) {
      pagesHint.textContent = 'This submission has no usable evidence.';
    } else {
      pagesHint.textContent = hasSelectedEvidence() ? '' : 'Select at least one page or file for AI.';
    }
    if (filesVisible()) {
      const unusedSuffix = unusedFiles.length ? `, ${unusedFiles.length} not sent` : '';
      filesSummary.textContent = `Files (${selectedFileCount} selected${unusedSuffix})`;
      filesHint.textContent = !hasSelectedEvidence()
        ? 'Select at least one page or file for AI.'
        : '';
    } else {
      filesHint.textContent = '';
    }
  }

  function updatePageSelectionVisuals() {
    const pagesByKey = new Map(allPages.map(page => [page.key, page]));
    for (const row of pagesEl.querySelectorAll('.page')) {
      const page = pagesByKey.get(row.dataset.pageKey);
      if (!page) continue;
      const selected = selectedKeys.has(page.key);
      const toggle = row.querySelector('.page-toggle');
      toggle.classList.toggle('selected', selected);
      toggle.setAttribute('aria-pressed', String(selected));
      toggle.setAttribute('aria-label', `${selected ? 'Deselect' : 'Select'} ${gsaEvidence.pageLabels(page).display}`);
    }
  }

  function setPageSelected(key, selected) {
    const has = selectedKeys.has(key);
    if (has === selected) return false;
    if (selected) selectedKeys.add(key);
    else selectedKeys.delete(key);
    selectionRevision += 1;
    invalidateSessionIfPrefixChanged();
    scheduleSelectionMemorySave();
    updatePageSelectionVisuals();
    updateActionEnabled();
    syncPreviewCheck();
    if (previewEl.open) renderPreview();
    return true;
  }

  function setAllPagesSelected(selected) {
    const next = selected
      ? new Set(allPages.map(page => page.key))
      : new Set();
    const changed = next.size !== selectedKeys.size
      || [...next].some(key => !selectedKeys.has(key));
    if (!changed) return;
    selectedKeys = next;
    selectionRevision += 1;
    invalidateSessionIfPrefixChanged();
    scheduleSelectionMemorySave();
    paintPages();
    syncPreviewCheck();
    if (previewEl.open) renderPreview();
  }

  function paintPages() {
    pagesEl.innerHTML = '';
    for (const p of thumbnailPages) {
      const row = document.createElement('div');
      row.className = 'page';
      row.dataset.pageKey = p.key;
      const labels = gsaEvidence.pageLabels(p);
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'page-toggle';
      toggle.title = labels.display;
      toggle.innerHTML = `<img alt="" src="${escHtml(p.thumb)}">`
        + (labels.thumbName
          ? `<span class="page-label" title="${escHtml(labels.display)}">${escHtml(labels.thumbName)}</span>`
          : '')
        + (labels.thumbNumber ? `<span class="page-number">${escHtml(labels.thumbNumber)}</span>` : '');
      toggle.draggable = false;
      toggle.addEventListener('pointerdown', ev => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        selectionDrag = {
          pointerId: ev.pointerId,
          targetSelected: !selectedKeys.has(p.key),
          touchedKeys: new Set(),
        };
        selectionDrag.touchedKeys.add(p.key);
        setPageSelected(p.key, selectionDrag.targetSelected);
      });
      toggle.addEventListener('click', ev => {
        if (ev.detail !== 0) return;
        setPageSelected(p.key, !selectedKeys.has(p.key));
      });
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'page-open';
      openBtn.draggable = false;
      openBtn.title = `Preview ${labels.display}`;
      openBtn.setAttribute('aria-label', `Preview ${labels.display}`);
      openBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
        + '<circle cx="10.5" cy="10.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/>'
        + '<path d="m15 15 5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
        + '</svg>';
      openBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        openPreview(p.key, openBtn);
      });
      row.append(toggle, openBtn);
      pagesEl.appendChild(row);
    }
    updatePageSelectionVisuals();
    updateActionEnabled();
  }
  function paintFiles() {
    filesEl.innerHTML = '';
    for (const file of textFiles) {
      const row = document.createElement('label');
      row.className = 'file-row';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = selectedFileKeys.has(file.key);
      check.title = 'Include for AI';
      check.addEventListener('change', () => {
        if (check.checked) selectedFileKeys.add(file.key);
        else selectedFileKeys.delete(file.key);
        selectionRevision += 1;
        invalidateSessionIfPrefixChanged();
        scheduleSelectionMemorySave();
        updateActionEnabled();
      });
      const name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = file.name;
      row.append(check, name);
      filesEl.appendChild(row);
    }
    for (const file of unusedFiles) {
      const row = document.createElement('div');
      row.className = 'file-row file-unused';
      row.textContent = `${file.name} — not sent`;
      filesEl.appendChild(row);
    }
    updateActionEnabled();
  }

  pagesEl.addEventListener('pointermove', ev => {
    if (!selectionDrag || ev.pointerId !== selectionDrag.pointerId) return;
    const target = ev.target instanceof Element ? ev.target.closest('.page') : null;
    if (!target || !pagesEl.contains(target)) return;
    const key = target.dataset.pageKey;
    if (!key || selectionDrag.touchedKeys.has(key)) return;
    selectionDrag.touchedKeys.add(key);
    setPageSelected(key, selectionDrag.targetSelected);
  });

  function endPageSelectionDrag(ev) {
    if (selectionDrag && (ev.pointerId == null || ev.pointerId === selectionDrag.pointerId)) {
      selectionDrag = null;
    }
  }
  window.addEventListener('pointerup', endPageSelectionDrag, true);
  window.addEventListener('pointercancel', endPageSelectionDrag, true);

  for (const [button, selected] of [[pagesNoneBtn, false], [pagesAllBtn, true]]) {
    button.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      setAllPagesSelected(selected);
    });
  }

  function syncPreviewCheck() {
    if (!previewEl.open || !allPages[previewIndex]) return;
    previewCheck.checked = selectedKeys.has(allPages[previewIndex].key);
  }

  function renderPreview() {
    const page = allPages[previewIndex];
    if (!page) return;
    const labels = gsaEvidence.pageLabels(page);
    previewInfo.innerHTML = `<span class="preview-selection">${escHtml(labels.source)} (${selectedPageList().length} selected)</span>`
      + ` <span class="preview-position">${previewIndex + 1} / ${allPages.length}</span>`;
    previewCheck.checked = selectedKeys.has(page.key);
    previewPrev.disabled = previewIndex <= 0;
    previewNext.disabled = previewIndex >= allPages.length - 1;
    previewErr.hidden = true;
    previewImg.hidden = false;
    previewImg.alt = labels.display;
    previewImg.onload = () => {
      previewErr.hidden = true;
      previewImg.hidden = false;
    };
    previewImg.onerror = () => {
      previewImg.hidden = true;
      previewErr.hidden = false;
      previewErr.textContent = `Failed to load ${labels.display}`;
    };
    previewImg.src = page.url;
  }

  function openPreview(key, opener) {
    const idx = allPages.findIndex(p => p.key === key);
    if (idx < 0) return;
    previewIndex = idx;
    previewOpener = opener || null;
    renderPreview();
    if (!previewEl.open) {
      previewEl.showModal();
      previewCheck.focus({ preventScroll: true });
    }
  }

  function closePreview() {
    if (previewEl.open) previewEl.close();
    const opener = previewOpener;
    previewOpener = null;
    if (opener && typeof opener.focus === 'function') opener.focus();
  }

  previewPrev.addEventListener('mousedown', ev => ev.preventDefault());
  previewNext.addEventListener('mousedown', ev => ev.preventDefault());
  function stepPreview(delta) {
    const next = previewIndex + delta;
    if (next < 0 || next >= allPages.length) return;
    previewIndex = next;
    renderPreview();
  }

  previewPrev.addEventListener('click', () => stepPreview(-1));
  previewNext.addEventListener('click', () => stepPreview(1));
  previewCheck.addEventListener('change', () => {
    const page = allPages[previewIndex];
    if (!page) return;
    setPageSelected(page.key, previewCheck.checked);
    renderPreview();
  });
  previewEl.addEventListener('cancel', ev => {
    ev.preventDefault();
    closePreview();
  });
  previewEl.addEventListener('click', ev => {
    if (ev.target === previewEl) closePreview();
  });
  window.addEventListener('keydown', ev => {
    if (!previewEl.open) return;
    const isPreviewKey = ev.key === 'ArrowLeft' || ev.key === 'ArrowRight'
      || ev.key === '[' || ev.key === ']'
      || ev.key === 'Escape' || ev.key === 'p' || ev.key === 'P'
      || ev.key === ' ' || ev.code === 'Space';
    if (!isPreviewKey) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (ev.key === 'ArrowLeft' || ev.key === '[') {
      stepPreview(-1);
    } else if (ev.key === 'ArrowRight' || ev.key === ']') {
      stepPreview(1);
    } else if (ev.key === 'Escape' || ev.key === 'p' || ev.key === 'P') {
      closePreview();
    } else {
      previewCheck.click();
    }
  }, true);

  function applyPropsToUi(props, pdfPages = rasterizedPdfPages, warnings = evidenceWarnings) {
    allFiles = gsaEvidence.filesFromProps(props);
    textFiles = allFiles
      .filter(file => file.kind === 'text')
      .sort((a, b) => a.path.localeCompare(b.path));
    unusedFiles = allFiles.filter(file => file.kind === 'unused');
    rasterizedPdfPages = pdfPages;
    evidenceWarnings = Array.isArray(warnings) ? warnings : [];
    const gradescopePages = gsaEvidence.pagesFromProps(props);
    const imagePages = gsaEvidence.imagePagesFromFiles(allFiles, gradescopePages.length + 1);
    allPages = [...gradescopePages, ...imagePages, ...pdfPages];
    thumbnailPages = gsaEvidence.thumbnailPagesFrom(allPages);
    ingestPages(allPages);
    ingestFiles(allFiles);
    paintPages();
    paintFiles();
    syncPagesDrawerVisibility();
    if (previewEl.open) renderPreview();
    const nextAssignment = Number(props?.assignment?.id);
    if (Number.isSafeInteger(nextAssignment) && nextAssignment >= 1 && nextAssignment !== assignmentId) {
      assignmentId = nextAssignment;
      loadQuestionState();
    }
  }

  function clearEvidence() {
    allPages = [];
    thumbnailPages = [];
    allFiles = [];
    textFiles = [];
    unusedFiles = [];
    rasterizedPdfPages = [];
    evidenceWarnings = [];
    ingestPages(allPages);
    ingestFiles(allFiles);
    paintPages();
    paintFiles();
    syncPagesDrawerVisibility();
  }

  async function loadLivePropsSingleFlight(navKey) {
    if (propsFlight && propsFlight.navKey === navKey) return propsFlight.promise;
    const promise = fetchLiveProps().then(props => {
      propsSnapshot = { navKey, props };
      return props;
    }).finally(() => {
      if (propsFlight && propsFlight.promise === promise) propsFlight = null;
    });
    propsFlight = { navKey, promise };
    return promise;
  }

  function consumePropsSnapshot(navKey) {
    if (!propsSnapshot || propsSnapshot.navKey !== navKey) return null;
    return propsSnapshot.props;
  }

  function invalidatePropsSnapshot() {
    propsSnapshot = null;
  }

  async function requestPdfPages(files, navKey, sessionId = evidenceSessionId) {
    const response = await chrome.runtime.sendMessage({
      type: 'rasterizePdfs',
      sessionId,
      navKey,
      files: files.map(file => ({
        id: file.id,
        name: file.name,
        url: file.url,
      })),
    });
    if (!response?.ok) {
      throw new Error(response?.error || 'PDF rasterization failed');
    }
    return Array.isArray(response.pages) ? response.pages : [];
  }

  function setEvidenceLoading(text) {
    evidenceLoading = text;
    syncPagesDrawerVisibility();
    updateActionEnabled();
  }

  async function loadPages() {
    const thisLoad = ++pagesLoadId;
    const key = currentNavKey;
    setEvidenceLoading('Loading submission…');
    try {
      const props = await loadLivePropsSingleFlight(key);
      if (thisLoad !== pagesLoadId) return false;
      if (navKeyFromUrl() !== key) return false;
      const rememberedSelection = await loadSelectionMemory(props);
      if (thisLoad !== pagesLoadId || navKeyFromUrl() !== key) return false;
      const selectionRevisionAtApply = selectionRevision;
      const files = gsaEvidence.filesFromProps(props);
      const pdfs = files.filter(file => file.kind === 'pdf');
      applyPropsToUi(props, [], []);
      let pdfPages = [];
      let warnings = [];
      if (pdfs.length) {
        setEvidenceLoading('Reading PDF…');
        try {
          pdfPages = await requestPdfPages(pdfs, key, evidenceSessionId);
        } catch (err) {
          warnings = pdfs.map(file => ({ name: file.name, reason: err.message }));
          console.error('[GS Assist] PDF evidence unavailable:', err);
        }
      }
      if (thisLoad !== pagesLoadId || navKeyFromUrl() !== key) return false;
      applyPropsToUi(props, pdfPages, warnings);
      restoreSelectionMemory(rememberedSelection, selectionRevisionAtApply);
      return warnings.length === 0;
    } catch (err) {
      if (thisLoad !== pagesLoadId || navKeyFromUrl() !== key) return false;
      console.error('[GS Assist] Evidence load failed:', err);
      clearEvidence();
      setPanelStatus('Error');
      resultEl.innerHTML = `<div class="err">${escHtml(err.message)}</div>`;
      return false;
    } finally {
      if (thisLoad === pagesLoadId) setEvidenceLoading(null);
    }
  }

  function closePort() {
    if (!activePort) return;
    const port = activePort;
    activePort = null;
    port.disconnect();
  }

  function clearAskHistoryUi() {
    askLogEl.replaceChildren();
    askInput.value = '';
  }

  function appendAskMessage(role, text) {
    const el = document.createElement('div');
    el.className = `ask-msg ${role}`;
    el.textContent = text;
    askLogEl.appendChild(el);
    askLogEl.scrollTop = askLogEl.scrollHeight;
  }

  function renderAskHistory() {
    askLogEl.replaceChildren();
    const session = submissionSession;
    if (session?.gradeDecisionJson) {
      appendAskMessage('assistant', 'Grade decision saved for this conversation.');
    }
    const history = session?.askHistory || [];
    for (const turn of history) {
      appendAskMessage(turn.role, turn.role === 'user' ? turn.content : JSON.parse(turn.content).reply);
    }
  }

  modelSel.addEventListener('change', () => {
    thinkingLevel = currentProfile().thinking.default;
    renderThinking();
    persistPanel();
  });
  thinkEl.addEventListener('change', () => {
    thinkingLevel = thinkEl.value;
    persistPanel();
  });
  generateCommentEl.addEventListener('change', persistPanel);
  fullAutoEl.addEventListener('change', () => {
    persistPanel();
    if (!fullAutoEl.checked) fullAutoRunning = false;
  });
  function showAskPanel(show) {
    askPanel.hidden = !show;
    askToggleBtn.setAttribute('aria-pressed', String(show));
  }
  askToggleBtn.addEventListener('click', () => {
    setCompleteTheme(false);
    showAskPanel(askPanel.hidden);
    if (!askPanel.hidden) askInput.focus();
  });
  shadow.getElementById('gsa-open-settings').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'openOptions' });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[GSA_STORAGE_KEY]) {
      gsaRequestConfig().then(cfg => {
        config = cfg;
        discardSubmissionSession();
        fillModels();
        persistPanel();
      }).catch(err => {
        resultEl.innerHTML = `<div class="err">${escHtml(err.message)}</div>`;
      });
    }
  });

  new MutationObserver(() => {
    const key = navKeyFromUrl();
    if (key && key !== currentNavKey) resetForNavigation();
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src', 'alt', 'href'],
  });

  function clearSessionDecision() {
    if (!submissionSession) return;
    submissionSession.gradeDecision = null;
    submissionSession.gradeDecisionJson = null;
    renderAskHistory();
  }

  function rejectSessionDecision(decision) {
    if (!submissionSession?.gradeDecision || !decision) return;
    if (sameDecision(submissionSession.gradeDecision, decision)) clearSessionDecision();
  }

  function adoptSessionDecision(decision) {
    if (!submissionSession || !decision) return;
    const adopted = {
      navKey: decision.navKey,
      rubricSignature: decision.rubricSignature,
      applied_ids: decision.applied_ids,
      rubric: decision.rubric,
      point_adjustment: decision.point_adjustment,
      grading_reason: decision.grading_reason,
      comment: decision.comment,
    };
    submissionSession.gradeDecision = adopted;
    submissionSession.gradeDecisionJson = canonicalDecisionJson(adopted);
    renderAskHistory();
    return adopted;
  }

  function resetForNavigation() {
    currentNavKey = navKeyFromUrl();
    runId += 1;
    closePort();
    busyMode = null;
    gradeBaseline = null;
    gradeRubric = null;
    resultEl.innerHTML = '';
    setPanelStatus('');
    discardSubmissionSession();
    clearWorkerSession(evidenceSessionId);
    evidenceSessionId = newSessionId();
    clearAskHistoryUi();
    closePreview();
    setBusy(null);
    setCompleteTheme(false);
    selectionDrag = null;
    selectionRevision = 0;
    selectionMemoryIdentity = null;
    clearTimeout(selectionSaveTimer);
    selectionSaveTimer = null;
    filesDrawer.open = true;
    showAskPanel(false);
    invalidatePropsSnapshot();
    const qid = questionIdFromUrl();
    if (qid !== currentQuestionId) {
      saveFields();
      currentQuestionId = qid;
      gsaLoadQuestionFields(assignmentId, currentQuestionId).then(fields => {
        questionEl.value = fields.question;
        refEl.value = fields.reference;
        questionDrawer.open = !questionEl.value.trim();
      });
    }
    clearEvidence();
    loadPages().then(() => {
      if (!fullAutoRunning) return;
      startGrade({ reuseSnapshot: true });
    });
  }

  function setBusy(mode) {
    busyMode = mode;
    for (const [button, own, idle] of [[gradeBtn, 'grade', 'Grade with AI'], [askBtn, 'ask', 'Send']]) {
      const stopping = mode === own;
      button.textContent = stopping ? 'Stop' : idle;
      button.classList.toggle('btn-stop', stopping);
    }
    updateActionEnabled();
  }

  function showError(message) {
    closePort();
    setBusy(null);
    fullAutoRunning = false;
    setCompleteTheme(false);
    setPanelStatus('Error');
    resultEl.innerHTML = `<div class="err">${escHtml(message)}</div>`;
  }

  function stopRun(message) {
    runId += 1;
    closePort();
    setBusy(null);
    fullAutoRunning = false;
    setCompleteTheme(false);
    setPanelStatus(message || 'Stopped');
    resultEl.innerHTML = '';
  }

  function formatPrepBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n)) return 'unknown';
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.round(n / 1024)} KB`;
  }

  function formatPrepDimensions(dimensions) {
    return `${dimensions.width}×${dimensions.height}`;
  }

  function imagePrepHtml(items) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return '';
    let html = '<details class="details"><summary>Image prep</summary><div class="image-prep">';
    for (const item of list) {
      const original = item.original;
      const cropped = item.cropped;
      const output = item.output;
      html += '<div class="image-prep-item">';
      if (typeof item.thumbnailDataUrl === 'string' && item.thumbnailDataUrl) {
        html += `<img src="${escHtml(item.thumbnailDataUrl)}" alt="${escHtml(item.label || 'Processed page')}">`;
      }
      html += '<div class="image-prep-meta">';
      html += `<div>${escHtml(item.label || 'Page')}</div>`;
      html += `<div class="muted">${formatPrepDimensions(original)} → ${formatPrepDimensions(cropped)} → ${formatPrepDimensions(output)}</div>`;
      html += `<div class="muted">${formatPrepBytes(original.bytes)} → ${formatPrepBytes(output.bytes)} · ${Number(item.elapsedMs) || 0} ms</div>`;
      html += '</div></div>';
    }
    return html + '</div></details>';
  }

  function thinkingHtml(reasoning) {
    return reasoning
      ? `<details class="details"><summary>Thinking</summary><pre class="thinkbox">${escHtml(reasoning)}</pre></details>`
      : '';
  }

  function decisionJsonHtml(decision, label = 'JSON') {
    return `<details class="details"><summary>${escHtml(label)}</summary>`
      + `<pre class="thinkbox">${escHtml(JSON.stringify(decisionToJson(decision), null, 2))}</pre></details>`;
  }

  function decisionDisplayHtml(decision, { applied = false } = {}) {
    const reason = String(decision.grading_reason || '').trim();
    const reasonLabel = applied ? 'Applied reason' : 'Reason';
    if (!reason) return decisionJsonHtml(decision, applied ? 'Applied JSON' : 'JSON');
    let html = '<div class="grading-notes">';
    html += `<div class="grading-notes-label">${escHtml(reasonLabel)}</div>`;
    const entries = gsaParseGradingReason(reason);
    if (!entries) {
      html += `<pre class="thinkbox grading-notes-body">${escHtml(reason)}</pre>`;
    } else {
      html += '<div class="reason-lines">';
      for (const entry of entries) {
        const tone = decision.rubric?.[entry.ref] === 'ON' ? 'on' : 'off';
        const item = gradeRubric?.items.find(item => item.ref === entry.ref);
        const label = item?.ui_label || entry.ref;
        const description = item ? `<span class="muted">${escHtml(item.description)}</span><br>` : '';
        html += `<div class="reason-line"><span class="reason-badge ${tone}" title="${escHtml(entry.ref)}">${escHtml(label)}</span><span class="reason-phrase">${description}${escHtml(entry.phrase)}</span></div>`;
      }
      html += '</div>';
    }
    html += '</div>';
    html += decisionJsonHtml(decision, applied ? 'Applied JSON' : 'JSON');
    return html;
  }

  function effectiveComment(decision) {
    return String(decision.grading_reason || '').trim() ? String(decision.comment || '') : '';
  }

  function renderGradeResult({
    decision,
    appliedDecision = null,
    writeErr = null,
    reasoning = '',
    imagePrep = [],
  }) {
    const diverged = appliedDecision
      && (!sameDecision(decision, appliedDecision) || !sameComment(decision, appliedDecision));
    resultEl.innerHTML = (writeErr ? `<div class="err">${escHtml(writeErr)}</div>` : '')
      + thinkingHtml(reasoning)
      + decisionDisplayHtml(decision)
      + (diverged ? decisionDisplayHtml(appliedDecision, { applied: true }) : '')
      + imagePrepHtml(imagePrep);
    setPanelStatus(writeErr ? 'Not applied' : 'Graded');
    setCompleteTheme(!writeErr);
  }

  function itemLabel(id) {
    const it = gradeRubric?.items.find(item => item.id === Number(id));
    const desc = it?.description ? it.description.replace(/\s+/g, ' ').trim() : '';
    return it ? `${it.ui_label || it.ref} — ${desc}` : String(id);
  }

  async function applyDecisionResult(decision, { requireReview = false, reasoning = '', imagePrep = [] } = {}) {
    const writeComment = !!generateCommentEl.checked;
    const thisRun = runId;
    try {
      const current = await readPageGrade();
      if (thisRun !== runId || navKeyFromUrl() !== decision.navKey) return { applied: false };
      const commentForWrite = writeComment ? effectiveComment(decision) : String(current.comment || '');
      const proposed = { ...decision, comment: commentForWrite };
      const concurrent = gradeBaseline ? !sameDecision(gradeBaseline, current) : false;
      const hadExisting = gradeBaseline ? hasDecision(gradeBaseline) : false;
      const scoreChanged = !sameDecision(current, proposed);
      const commentChanged = writeComment && !sameComment(current, proposed);
      const wouldChange = scoreChanged || commentChanged;
      if (requireReview) {
        if (!wouldChange) {
          setPanelStatus('No change');
          resultEl.innerHTML = thinkingHtml(reasoning) + decisionDisplayHtml(proposed) + imagePrepHtml(imagePrep);
          setCompleteTheme(false);
          return { applied: false };
        }
        renderDecisionConflict(proposed, current, concurrent, reasoning, { writeComment, imagePrep });
        return { applied: false };
      }
      if (!wouldChange || (!hadExisting && !concurrent)) {
        setPanelStatus('Saving…');
        const saved = await gsaGradescope.applyGrade({
          navKey: proposed.navKey,
          rubricSignature: proposed.rubricSignature,
          decision: proposed,
          writeComment,
        });
        if (thisRun !== runId || navKeyFromUrl() !== decision.navKey) return { applied: false };
        if (!sameDecision(saved, proposed) || (writeComment && !sameComment(saved, proposed))) {
          renderDecisionConflict(proposed, saved, true, reasoning, { writeComment, imagePrep });
          return { applied: false };
        }
        const adopted = adoptSessionDecision({ ...proposed, ...saved });
        renderGradeResult({
          decision: proposed,
          appliedDecision: adopted || proposed,
          reasoning,
          imagePrep,
        });
        return { applied: true };
      }
      renderDecisionConflict(proposed, current, concurrent, reasoning, { writeComment, imagePrep });
      return { applied: false };
    } catch (err) {
      if (thisRun !== runId || navKeyFromUrl() !== decision.navKey) return { applied: false };
      console.error('[GS Assist] Apply grading', err);
      rejectSessionDecision(decision);
      renderGradeResult({
        decision,
        writeErr: err.message,
        reasoning,
        imagePrep,
      });
      return { applied: false };
    }
  }

  function renderDecisionConflict(decision, current, concurrent, reasoning, {
    writeComment = false,
    imagePrep = [],
  } = {}) {
    setPanelStatus('Review');
    const aiSet = new Set(decision.applied_ids.map(Number));
    const curSet = new Set(current.applied_ids.map(Number));
    const adds = [...aiSet].filter(id => !curSet.has(id));
    const removes = [...curSet].filter(id => !aiSet.has(id));
    const pointsChanged = normalizePoints(decision.point_adjustment) !== normalizePoints(current.point_adjustment);
    const commentChanged = writeComment && !sameComment(current, decision);

    let html = '<div class="conflict">';
    html += concurrent
      ? '<div class="hint">Page grading changed while AI was running. Choose what to apply.</div>'
      : '<div class="hint">This page already has grading. Choose what to apply.</div>';
    for (const id of adds) {
      html += `<label class="row"><input type="checkbox" checked data-kind="add" data-id="${id}"><span class="add">Add ${escHtml(itemLabel(id))}</span></label>`;
    }
    for (const id of removes) {
      html += `<label class="row"><input type="checkbox" checked data-kind="remove" data-id="${id}"><span class="remove">Remove ${escHtml(itemLabel(id))}</span></label>`;
    }
    if (pointsChanged) {
      const from = normalizePoints(current.point_adjustment);
      const to = normalizePoints(decision.point_adjustment);
      html += `<label class="row"><input type="checkbox" checked data-kind="points"><span class="chg">Point adjustment: ${escHtml(from == null ? '(empty)' : String(from))} → ${escHtml(to == null ? '(empty)' : String(to))}</span></label>`;
    }
    if (commentChanged) {
      html += `<label class="row"><input type="checkbox" checked data-kind="comment"><span class="chg">Comment: ${escHtml(current.comment || '(empty)')} → ${escHtml(decision.comment || '(empty)')}</span></label>`;
    }
    html += thinkingHtml(reasoning) + decisionDisplayHtml(decision) + imagePrepHtml(imagePrep);
    html += '<div class="actions"><button type="button" class="btn btn-primary" id="gsa-apply-sel">Apply selected</button>'
      + '<button type="button" class="btn btn-secondary" id="gsa-keep-page">Keep page</button></div>';
    html += '</div>';
    resultEl.innerHTML = html;
    setCompleteTheme(false);
    resultEl.querySelector('#gsa-apply-sel').addEventListener('click', async event => {
      const thisRun = runId;
      event.currentTarget.disabled = true;
      resultEl.querySelector('#gsa-keep-page').disabled = true;
      setPanelStatus('Saving…');
      try {
        const live = await readPageGrade();
        if (thisRun !== runId || navKeyFromUrl() !== decision.navKey) return;
        const appliedIds = new Set(live.applied_ids.map(Number));
        resultEl.querySelectorAll('input[data-kind="add"]').forEach(el => {
          if (el.checked) appliedIds.add(Number(el.dataset.id));
        });
        resultEl.querySelectorAll('input[data-kind="remove"]').forEach(el => {
          if (el.checked) appliedIds.delete(Number(el.dataset.id));
        });
        const pointsOn = resultEl.querySelector('input[data-kind="points"]');
        const commentOn = resultEl.querySelector('input[data-kind="comment"]');
        const takeComment = writeComment && (!commentOn || commentOn.checked);
        const mergedIds = [...appliedIds];
        const rubric = gsaRubricRefs.statesFromAppliedIds(mergedIds, gradeRubric.items);
        const mergedPoints = pointsOn?.checked ? decision.point_adjustment : live.point_adjustment;
        const scoreMatches = sameDecision(decision, {
          applied_ids: mergedIds,
          point_adjustment: mergedPoints,
        });
        const merged = {
          navKey: decision.navKey,
          rubricSignature: decision.rubricSignature,
          applied_ids: mergedIds,
          rubric,
          point_adjustment: mergedPoints,
          grading_reason: scoreMatches ? decision.grading_reason : '',
          comment: takeComment ? decision.comment : live.comment,
        };
        const saved = await gsaGradescope.applyGrade({
          navKey: merged.navKey,
          rubricSignature: merged.rubricSignature,
          decision: merged,
          writeComment: takeComment,
        });
        if (thisRun !== runId || navKeyFromUrl() !== decision.navKey) return;
        if (!sameDecision(saved, merged) || (takeComment && !sameComment(saved, merged))) {
          renderDecisionConflict(merged, saved, true, reasoning, { writeComment: takeComment, imagePrep });
          return;
        }
        const adopted = adoptSessionDecision({ ...merged, ...saved });
        renderGradeResult({
          decision,
          appliedDecision: adopted || merged,
          reasoning,
          imagePrep,
        });
      } catch (err) {
        if (thisRun !== runId || navKeyFromUrl() !== decision.navKey) return;
        console.error('[GS Assist] Apply selected grading', err);
        rejectSessionDecision(decision);
        renderGradeResult({
          decision,
          writeErr: err.message,
          reasoning,
          imagePrep,
        });
      }
    });
    resultEl.querySelector('#gsa-keep-page').addEventListener('click', () => {
      rejectSessionDecision(decision);
      setPanelStatus('Kept page');
      resultEl.innerHTML = '';
      setCompleteTheme(false);
    });
  }

  function bindPortHandlers(port, thisRun, onResult) {
    let streamEl = null;
    let thinkBox = null;
    port.onMessage.addListener(async msg => {
      if (thisRun !== runId) return;
      switch (msg.type) {
        case 'status': {
          setPanelStatus(msg.text || '');
          break;
        }
        case 'thinking': {
          if (!thinkBox) {
            resultEl.innerHTML = '<details class="details" open><summary>Thinking</summary><pre class="thinkbox"></pre></details>'
              + '<pre class="stream"></pre>';
            thinkBox = resultEl.querySelector('.thinkbox');
            streamEl = resultEl.querySelector('.stream');
          }
          thinkBox.textContent = msg.text;
          thinkBox.scrollTop = thinkBox.scrollHeight;
          break;
        }
        case 'stream': {
          if (!streamEl) {
            if (!resultEl.querySelector('.stream')) {
              resultEl.insertAdjacentHTML('beforeend', '<pre class="stream"></pre>');
            }
            streamEl = resultEl.querySelector('.stream');
          }
          streamEl.textContent = msg.text;
          streamEl.scrollTop = streamEl.scrollHeight;
          break;
        }
        case 'result':
          closePort();
          await onResult(msg.data, { reasoning: msg.reasoning, imagePrep: msg.imagePrep });
          break;
        case 'error':
          showError(msg.error);
          break;
      }
    });
    port.onDisconnect.addListener(() => {
      if (activePort === port) {
        activePort = null;
        setBusy(null);
      }
    });
  }

  copyBtn.addEventListener('click', async () => {
    copyBtn.disabled = true;
    try {
      const props = await fetchLiveProps();
      const snapshot = await gsaGradescope.readSnapshot({ rubricSignature: rubricSignatureFromProps(props) });
      await navigator.clipboard.writeText(copyRubricText(snapshot, questionEl.value, refEl.value, notesEl.value));
      copyBtn.textContent = 'Copied';
      setTimeout(() => { copyBtn.textContent = 'Rubric'; }, 1500);
    } catch (err) {
      resultEl.innerHTML = `<div class="err">${escHtml(err.message)}</div>`;
    } finally {
      copyBtn.disabled = false;
    }
  });

  async function prepareRequestContext({
    thisRun,
    reuseSnapshot = false,
  } = {}) {
    const profile = currentProfile();
    if (!profile) throw new Error('No model is configured for the selected provider');
    const expectedKey = currentNavKey;
    let props = null;
    if (reuseSnapshot) {
      props = consumePropsSnapshot(expectedKey);
    }
    if (!props) {
      props = await loadLivePropsSingleFlight(expectedKey);
    }
    if (thisRun !== runId || currentNavKey !== expectedKey || navKeyFromUrl() !== expectedKey) {
      return null;
    }
    applyPropsToUi(props, rasterizedPdfPages);
    const selected = selectedImagePayload();
    const selectedFiles = selectedTextFileList().map(file => ({
      id: file.id,
      name: file.name,
      url: file.url,
    }));
    if (!selected.length && !selectedFiles.length) {
      throw new Error('Select at least one page or file');
    }
    const snapshot = await gsaGradescope.readSnapshot({ rubricSignature: rubricSignatureFromProps(props) });
    if (thisRun !== runId || snapshot.navKey !== expectedKey || navKeyFromUrl() !== expectedKey) return null;
    const currentGrade = snapshot.grade;
    const built = buildContextText(snapshot, {
      questionText: questionEl.value,
      notes: notesEl.value,
      reference: refEl.value,
    });
    gradeRubric = snapshot.rubric;
    return {
      profile,
      selected,
      selectedFiles,
      built,
      currentGrade,
      navKey: expectedKey,
      rubricSignature: built.signature,
      fingerprint: currentEvidenceFingerprint({
        pages: selected,
        files: selectedFiles,
        rubricSignature: built.signature,
      }),
    };
  }

  // A SubmissionSession freezes the request prefix so Grade and later Ask turns share it.
  function beginSession(ctx) {
    discardSubmissionSession();
    submissionSession = {
      sessionId: newSessionId(),
      navKey: ctx.navKey,
      frozenContextText: ctx.built.text,
      frozenGradingInstructions: ctx.built.notes,
      frozenImageUrls: ctx.selected,
      frozenTextFiles: ctx.selectedFiles,
      fingerprint: ctx.fingerprint,
      gradeDecision: null,
      gradeDecisionJson: null,
      askHistory: [],
      rubricItems: ctx.built.items,
      rubricSignature: ctx.rubricSignature,
    };
    return submissionSession;
  }

  function discussionSession(ctx) {
    const reusable = submissionSession?.navKey === ctx.navKey
      && submissionSession.fingerprint === ctx.fingerprint;
    return reusable ? submissionSession : beginSession(ctx);
  }

  function postModelMessage(type, session, extra = {}) {
    const port = chrome.runtime.connect({ name: 'grade' });
    activePort = port;
    port.postMessage({
      type,
      sessionId: session.sessionId,
      navKey: session.navKey,
      model: extra.model,
      thinking: thinkingLevel,
      contextText: session.frozenContextText,
      rubricRefs: session.rubricItems.map(item => item.ref),
      gradingInstructions: session.frozenGradingInstructions || '',
      imageUrls: session.frozenImageUrls,
      textFiles: session.frozenTextFiles,
      ...extra.payload,
    });
    return port;
  }

  async function startGrade({ reuseSnapshot = false } = {}) {
    setCompleteTheme(false);
    if (!hasSelectedEvidence()) {
      fullAutoRunning = false;
      setPanelStatus('Skipped: no evidence');
      pagesDrawer.open = allPages.length > 0;
      filesDrawer.open = filesVisible();
      resultEl.innerHTML = '<div class="hint">No pages or files are selected. Select at least one page or file before grading.</div>';
      return;
    }
    setPanelStatus('Preparing…');
    pagesDrawer.open = false;
    resultEl.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    const thisRun = ++runId;
    setBusy('grade');
    try {
      const ctx = await prepareRequestContext({
        thisRun,
        reuseSnapshot,
      });
      if (thisRun !== runId) return;
      if (!ctx) {
        closePort();
        setBusy(null);
        setPanelStatus('');
        return;
      }
      gradeBaseline = {
        applied_ids: ctx.currentGrade.applied_ids,
        point_adjustment: ctx.currentGrade.point_adjustment,
      };
      const session = beginSession(ctx);
      clearAskHistoryUi();
      const port = postModelMessage('grade', session, {
        model: ctx.profile.id,
        payload: {},
      });
      bindPortHandlers(port, thisRun, async (data, meta) => {
        try {
          const resolved = resolveDecisionFromModel(data, ctx.built.items);
          const decision = {
            navKey: ctx.navKey,
            rubricSignature: ctx.rubricSignature,
            ...resolved,
          };
          const result = await applyDecisionResult(decision, meta);
          if (thisRun !== runId) return;
          setBusy(null);
          if (result.applied) advanceFullAuto();
          else fullAutoRunning = false;
        } catch (err) {
          showError(err.message);
        }
      });
    } catch (err) {
      if (thisRun === runId) showError(err.message);
    }
  }

  async function startAsk() {
    const question = askInput.value.trim();
    if (!question) {
      setPanelStatus('Enter a question');
      return;
    }
    setCompleteTheme(false);
    setPanelStatus('Preparing…');
    showAskPanel(true);
    resultEl.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    const thisRun = ++runId;
    setBusy('ask');
    try {
      const ctx = await prepareRequestContext({ thisRun });
      if (thisRun !== runId) return;
      if (!ctx) {
        closePort();
        setBusy(null);
        setPanelStatus('');
        return;
      }
      gradeBaseline = {
        applied_ids: ctx.currentGrade.applied_ids,
        point_adjustment: ctx.currentGrade.point_adjustment,
      };
      const session = discussionSession(ctx);
      const historySnapshot = session.askHistory.map(t => ({ role: t.role, content: t.content }));
      const port = postModelMessage('ask', session, {
        model: ctx.profile.id,
        payload: {
          gradeDecisionJson: session.gradeDecisionJson || null,
          history: historySnapshot,
          question,
        },
      });
      bindPortHandlers(port, thisRun, async (data, meta) => {
        try {
          const resolved = data.grade == null
            ? null
            : resolveDecisionFromModel(data.grade, session.rubricItems || ctx.built.items);
          const stored = {
            reply: data.reply,
            grade: resolved ? decisionToJson(resolved) : null,
          };
          session.askHistory.push({ role: 'user', content: question });
          session.askHistory.push({ role: 'assistant', content: JSON.stringify(stored) });
          askInput.value = '';
          renderAskHistory();
          setBusy(null);
          if (!resolved) {
            setPanelStatus('Discussion');
            resultEl.innerHTML = thinkingHtml(meta.reasoning) + imagePrepHtml(meta.imagePrep);
            return;
          }
          const proposed = {
            navKey: session.navKey,
            rubricSignature: session.rubricSignature,
            ...resolved,
          };
          await applyDecisionResult(proposed, { ...meta, requireReview: true });
        } catch (err) {
          showError(err.message);
        }
      });
    } catch (err) {
      if (thisRun === runId) showError(err.message);
    }
  }

  function nextUngradedButton() {
    return [...document.querySelectorAll('a,button')].find(el => {
      const name = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
      return name === 'Next Ungraded';
    }) || null;
  }

  function advanceFullAuto() {
    if (!fullAutoRunning) return;
    const btn = nextUngradedButton();
    if (!btn || btn.disabled) {
      fullAutoRunning = false;
      return;
    }
    btn.click();
  }

  function requestGrade() {
    if (busyMode === 'grade') {
      stopRun('Stopped');
      return;
    }
    if (busyMode) return;
    setCompleteTheme(false);
    if (!questionEl.value.trim()) {
      setPanelStatus('Question empty');
      resultEl.innerHTML = '<div class="hint">Question is empty. The original problem text helps the model grade accurately.</div>'
        + '<div class="actions">'
        + '<button type="button" class="btn btn-primary" id="gsa-grade-anyway">Grade anyway</button>'
        + '<button type="button" class="btn btn-secondary" id="gsa-grade-cancel">Cancel</button>'
        + '</div>';
      resultEl.querySelector('#gsa-grade-anyway').addEventListener('click', () => {
        if (fullAutoEl.checked) fullAutoRunning = true;
        startGrade();
      });
      resultEl.querySelector('#gsa-grade-cancel').addEventListener('click', () => {
        setPanelStatus('');
        resultEl.innerHTML = '';
      });
      return;
    }
    if (fullAutoEl.checked) fullAutoRunning = true;
    startGrade();
  }

  gradeBtn.addEventListener('click', () => {
    requestGrade();
  });

  askBtn.addEventListener('click', () => {
    if (busyMode === 'ask') {
      stopRun('Stopped');
      return;
    }
    if (busyMode) return;
    setCompleteTheme(false);
    startAsk();
  });

  function isTypingTarget(el) {
    if (!(el instanceof Element)) return false;
    if (el.closest('textarea')) return true;
    const input = el.closest('input');
    if (!input) return false;
    const type = (input.getAttribute('type') || 'text').toLowerCase();
    return type !== 'checkbox' && type !== 'radio' && type !== 'button';
  }

  panel.tabIndex = -1;
  shadow.addEventListener('pointerdown', ev => {
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target || isTypingTarget(target)) return;
    if (target.closest('button, a, summary, select, input, label, dialog')) return;
    panel.focus({ preventScroll: true });
  });

  shadow.addEventListener('keydown', ev => {
    if (previewEl.open) return;
    const target = ev.target instanceof Element ? ev.target : null;
    if (isTypingTarget(target)) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const applyBtn = resultEl.querySelector('#gsa-apply-sel');
      if (applyBtn) applyBtn.click();
      else requestGrade();
      return;
    }
    if (ev.key === 'p' || ev.key === 'P') {
      ev.preventDefault();
      const focusedPage = target?.closest('.page');
      if (focusedPage?.dataset.pageKey) {
        openPreview(focusedPage.dataset.pageKey, focusedPage.querySelector('.page-open'));
        return;
      }
      const first = selectedPageList()[0];
      if (first) openPreview(first.key);
    }
  });

  generateCommentEl.checked = panelState.generateComment !== false;
  fullAutoEl.checked = !!panelState.fullAuto;
  fillModels();
  persistPanel();
  await loadQuestionState();
  await loadPages();
}

init().catch(err => {
  console.error('GS Assist', err);
});

})();
