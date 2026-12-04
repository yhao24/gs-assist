'use strict';

function gsaEscHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const GSA_PANEL_CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; margin: 0; }
[hidden] { display: none !important; }
.panel {
  --gsa-accent: #89b4fa;
  --gsa-accent-hover: #74c7ec;
  --gsa-bg: #1e1e2e;
  --gsa-surface: #313244;
  --gsa-border: #45475a;
  position: fixed; top: auto; right: auto; bottom: 52px; left: 12px; z-index: 999999;
  width: min(440px, calc(100vw - 24px)); min-width: min(360px, calc(100vw - 24px));
  max-width: calc(100vw - 24px); max-height: calc(100vh - 24px);
  background: var(--gsa-bg); color: #cdd6f4;
  border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.45);
  display: flex; flex-direction: column; overflow: hidden; font-size: 14px; line-height: 1.45;
  transition: background 250ms ease, box-shadow 250ms ease;
}
.panel.complete {
  --gsa-accent: #a6e3a1;
  --gsa-accent-hover: #94e2d5;
  --gsa-bg: #1a2a1f;
  --gsa-surface: #243028;
  --gsa-border: #3d5244;
}
.hdr {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px 12px; background: var(--gsa-surface); border-radius: 10px 10px 0 0;
  transition: background 250ms ease; cursor: move;
}
.hdr .brand {
  display: block; background: none; border: none; color: var(--gsa-accent); cursor: pointer;
  font-size: 13px; font-weight: 600; padding: 0; line-height: inherit; text-align: left;
  transition: color 250ms ease;
}
.hdr .brand:hover { color: #cdd6f4; }
.hdr-status {
  min-width: 0;
  text-align: center;
  font-size: 12px;
  color: #a6adc8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.panel.complete .hdr-status { color: var(--gsa-accent); }
.hdr-actions { display: flex; align-items: center; gap: 2px; }
.hdr button { background: none; border: none; color: #a6adc8; cursor: pointer;
  font-size: 16px; padding: 0 5px; line-height: 1; }
.hdr button:hover { color: #cdd6f4; }
.hdr .settings {
  font-size: 16px; color: var(--gsa-accent); padding: 0 5px;
  transition: color 250ms ease;
}
.hdr .settings:hover { color: #cdd6f4; }
.body { padding: 10px 12px; overflow-y: auto; flex: 1; min-height: 0; }
.collapsed .body { display: none; }
.panel.collapsed {
  width: max-content !important; min-width: 0 !important;
  height: auto !important; min-height: 0 !important;
  max-width: calc(100vw - 24px); opacity: 0.7;
}
.panel.collapsed .hdr { justify-content: flex-start; display: flex; }
.panel.collapsed .hdr-status,
.panel.collapsed .hdr-actions,
.panel.collapsed .settings { display: none; }
.panel.collapsed .resize-handle { display: none; }
.btn { padding: 7px; border: none; border-radius: 6px; cursor: pointer;
  font-size: 13px; font-weight: 500; }
.btn-primary {
  background: var(--gsa-accent); color: #1e1e2e;
  transition: background 250ms ease;
}
.btn-primary:hover { background: var(--gsa-accent-hover); }
.btn-primary:disabled { background: #585b70; color: #a6adc8; cursor: not-allowed; }
.btn-secondary { background: var(--gsa-surface); color: #cdd6f4; border: 1px solid var(--gsa-border); transition: background 250ms ease, border-color 250ms ease; }
.btn-secondary:hover { background: #45475a; }
.btn-secondary:disabled { background: var(--gsa-surface); color: #a6adc8; cursor: not-allowed; }
.btn-stop { background: #f38ba8; color: #1e1e2e; }
.btn-stop:hover { background: #eba0ac; }
.actions { display: flex; gap: 8px; margin-top: 8px; }
.actions .btn { flex: 1; }
.field { margin-top: 8px; }
.field label, .field-label { display: block; color: #a6adc8; font-size: 13px; margin-bottom: 4px; }
select, textarea, input[type=text], input[type=number] {
  display: block; width: 100%; background: var(--gsa-surface); color: #cdd6f4; border: 1px solid var(--gsa-border);
  border-radius: 4px; padding: 4px 6px; font-size: 13px; font-family: inherit;
  transition: background 250ms ease, border-color 250ms ease;
}
select:focus, textarea:focus, input:focus { outline: none; border-color: var(--gsa-accent); }
.hint { color: #a6adc8; font-size: 12px; margin-top: 6px; }
.err { background: #45273a; color: #f38ba8; padding: 8px; border-radius: 6px;
  margin-top: 8px; font-size: 12px; word-break: break-word; white-space: pre-wrap; }
.warn { color: #f9e2af; }
.ok { color: #a6e3a1; }
.muted { color: #a6adc8; }
.status { margin-top: 8px; font-size: 12px; color: #a6adc8; }
.status.ok { color: #a6e3a1; }
.body,
.ask-log,
.thinkbox,
.stream,
.conflict .chg {
  scrollbar-width: thin;
  scrollbar-color: #585b70 transparent;
}
.body::-webkit-scrollbar,
.ask-log::-webkit-scrollbar,
.thinkbox::-webkit-scrollbar,
.stream::-webkit-scrollbar,
.conflict .chg::-webkit-scrollbar {
  width: 8px; height: 8px;
}
.body::-webkit-scrollbar-track,
.ask-log::-webkit-scrollbar-track,
.thinkbox::-webkit-scrollbar-track,
.stream::-webkit-scrollbar-track,
.conflict .chg::-webkit-scrollbar-track {
  background: transparent;
}
.body::-webkit-scrollbar-thumb,
.ask-log::-webkit-scrollbar-thumb,
.thinkbox::-webkit-scrollbar-thumb,
.stream::-webkit-scrollbar-thumb,
.conflict .chg::-webkit-scrollbar-thumb {
  background: #585b70; border-radius: 4px;
}
.body::-webkit-scrollbar-thumb:hover,
.ask-log::-webkit-scrollbar-thumb:hover,
.thinkbox::-webkit-scrollbar-thumb:hover,
.stream::-webkit-scrollbar-thumb:hover,
.conflict .chg::-webkit-scrollbar-thumb:hover {
  background: #6c7086;
}
.resize-handle {
  position: absolute; z-index: 4; touch-action: none;
}
.resize-handle.corner {
  right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize;
}
.resize-handle.left {
  left: 0; top: 40px; bottom: 0; width: 6px; cursor: ew-resize;
}
`;

const GSA_PANEL_STORAGE_KEY = 'gsaPanel';
const GSA_PANEL_MARGIN = 12;
const GSA_PANEL_MIN_WIDTH = 360;
const GSA_PANEL_MIN_HEIGHT = 280;

function gsaFinite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function gsaClamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

async function gsaLoadPanelState() {
  return (await chrome.storage.local.get(GSA_PANEL_STORAGE_KEY))[GSA_PANEL_STORAGE_KEY] || {};
}

// A null value removes that key.
async function gsaPatchPanelState(patch) {
  const current = await gsaLoadPanelState();
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) delete current[key];
    else current[key] = value;
  }
  await chrome.storage.local.set({ [GSA_PANEL_STORAGE_KEY]: current });
}

function gsaPanelGeometry(panel) {
  return { ...panel.__gsaGeometry };
}

function gsaApplyPanelGeometry(panel, state = {}) {
  const viewportW = window.innerWidth;
  const viewportH = window.innerHeight;
  const maxWidth = Math.max(0, viewportW - GSA_PANEL_MARGIN * 2);
  const maxHeight = Math.max(0, viewportH - GSA_PANEL_MARGIN * 2);
  const minWidth = Math.min(GSA_PANEL_MIN_WIDTH, maxWidth);
  const minHeight = Math.min(GSA_PANEL_MIN_HEIGHT, maxHeight);
  const prev = panel.__gsaGeometry || {};
  const width = gsaClamp(
    gsaFinite(state.width) ? state.width : (gsaFinite(prev.width) ? prev.width : Math.min(440, maxWidth)),
    minWidth,
    maxWidth,
  );
  const height = Object.prototype.hasOwnProperty.call(state, 'height')
    ? (gsaFinite(state.height) ? gsaClamp(state.height, minHeight, maxHeight) : null)
    : (gsaFinite(prev.height) ? gsaClamp(prev.height, minHeight, maxHeight) : null);
  const collapsed = panel.classList.contains('collapsed');
  if (!collapsed) {
    panel.style.width = `${Math.round(width)}px`;
    panel.style.height = height == null ? '' : `${Math.round(height)}px`;
  }
  const rendered = panel.getBoundingClientRect();
  const usedH = Math.round(rendered.height) || minHeight;
  const defaultLeft = GSA_PANEL_MARGIN;
  const defaultTop = Math.max(GSA_PANEL_MARGIN, viewportH - 52 - usedH);
  const left = gsaClamp(
    gsaFinite(state.left) ? state.left : (gsaFinite(prev.left) ? prev.left : defaultLeft),
    GSA_PANEL_MARGIN,
    Math.max(GSA_PANEL_MARGIN, viewportW - GSA_PANEL_MARGIN - Math.round(rendered.width || width)),
  );
  const top = gsaClamp(
    gsaFinite(state.top) ? state.top : (gsaFinite(prev.top) ? prev.top : defaultTop),
    GSA_PANEL_MARGIN,
    Math.max(GSA_PANEL_MARGIN, viewportH - GSA_PANEL_MARGIN - usedH),
  );
  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
  panel.style.bottom = 'auto';
  const next = { left: Math.round(left), top: Math.round(top), width: Math.round(width) };
  if (height != null) next.height = Math.round(height);
  panel.__gsaGeometry = next;
  return next;
}

function gsaSavePanelGeometry(panel) {
  const { left, top, width, height = null } = gsaPanelGeometry(panel);
  gsaPatchPanelState({ left, top, width, height });
}

function gsaSetupPanelGeometry(panel) {
  let interaction = null;

  function apply(state) {
    return gsaApplyPanelGeometry(panel, { ...gsaPanelGeometry(panel), ...state });
  }

  const header = panel.querySelector('.hdr');
  header.addEventListener('pointerdown', ev => {
    if (ev.target.closest('button')) return;
    const start = gsaApplyPanelGeometry(panel, gsaPanelGeometry(panel));
    interaction = {
      kind: 'move',
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      startLeft: start.left,
      startTop: start.top,
    };
    header.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  header.addEventListener('pointermove', ev => {
    if (!interaction || interaction.pointerId !== ev.pointerId || interaction.kind !== 'move') return;
    apply({
      left: interaction.startLeft + ev.clientX - interaction.startX,
      top: interaction.startTop + ev.clientY - interaction.startY,
    });
  });
  header.addEventListener('pointerup', () => {
    if (!interaction) return;
    interaction = null;
    gsaSavePanelGeometry(panel);
  });
  header.addEventListener('pointercancel', () => { interaction = null; });

  for (const handle of [
    Object.assign(document.createElement('div'), { className: 'resize-handle corner' }),
    Object.assign(document.createElement('div'), { className: 'resize-handle left' }),
  ]) {
    panel.appendChild(handle);
    handle.addEventListener('pointerdown', ev => {
      if (panel.classList.contains('collapsed')) return;
      const start = gsaApplyPanelGeometry(panel, gsaPanelGeometry(panel));
      interaction = {
        kind: handle.classList.contains('left') ? 'resize-left' : 'resize-corner',
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        startLeft: start.left,
        startTop: start.top,
        startWidth: start.width,
        startHeight: start.height == null ? panel.getBoundingClientRect().height : start.height,
        right: start.left + start.width,
      };
      handle.setPointerCapture(ev.pointerId);
      ev.preventDefault();
      ev.stopPropagation();
    });
    handle.addEventListener('pointermove', ev => {
      if (!interaction || interaction.pointerId !== ev.pointerId) return;
      const dx = ev.clientX - interaction.startX;
      const dy = ev.clientY - interaction.startY;
      if (interaction.kind === 'resize-corner') {
        apply({
          width: interaction.startWidth + dx,
          height: interaction.startHeight + dy,
        });
      } else {
        apply({
          left: interaction.startLeft + dx,
          width: interaction.right - (interaction.startLeft + dx),
        });
      }
    });
    handle.addEventListener('pointerup', () => {
      if (!interaction) return;
      interaction = null;
      gsaSavePanelGeometry(panel);
    });
    handle.addEventListener('pointercancel', () => { interaction = null; });
    if (handle.classList.contains('corner')) {
      handle.addEventListener('dblclick', ev => {
        ev.preventDefault();
        apply({ height: null });
        gsaSavePanelGeometry(panel);
      });
    }
  }

  window.addEventListener('resize', () => {
    gsaApplyPanelGeometry(panel, gsaPanelGeometry(panel));
  });
  gsaApplyPanelGeometry(panel);

  gsaLoadPanelState().then(({ left, top, width, height = null }) => {
    gsaApplyPanelGeometry(panel, { left, top, width, height });
  });
}

function gsaMountPanel({ hostId, extraCss = '', bodyHtml }) {
  const host = document.createElement('div');
  host.id = hostId;
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = GSA_PANEL_CSS + extraCss;
  shadow.appendChild(style);

  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML = `
    <div class="hdr">
      <button type="button" class="brand" id="panel-toggle" title="Collapse">GS Assist</button>
      <div class="hdr-status" id="gsa-hdr-status" aria-live="polite"></div>
      <div class="hdr-actions">
        <button type="button" class="settings" id="settings-btn" title="Settings" aria-label="Settings">⚙</button>
      </div>
    </div>
    <div class="body">${bodyHtml}</div>`;
  shadow.appendChild(panel);
  document.body.appendChild(host);

  gsaSetupPanelGeometry(panel);

  for (const type of ['keydown', 'keypress', 'keyup']) {
    shadow.addEventListener(type, event => event.stopPropagation());
  }

  shadow.getElementById('settings-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'openOptions' });
  });
  const toggleBtn = shadow.getElementById('panel-toggle');
  function setCollapsed(collapsed) {
    panel.classList.toggle('collapsed', collapsed);
    gsaApplyPanelGeometry(panel, gsaPanelGeometry(panel));
    toggleBtn.title = collapsed ? 'Expand' : 'Collapse';
  }
  toggleBtn.addEventListener('click', () => {
    const collapsed = !panel.classList.contains('collapsed');
    setCollapsed(collapsed);
    gsaPatchPanelState({ collapsed: collapsed || null });
  });
  gsaLoadPanelState().then(({ collapsed }) => { if (collapsed) setCollapsed(true); });
  return { shadow, panel };
}
