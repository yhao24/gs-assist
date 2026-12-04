'use strict';

(function (root) {
function dumpYaml(value) {
  return dumpObject(value, 0) + '\n';
}

function dumpObject(obj, indent) {
  const pad = '  '.repeat(indent);
  return Object.entries(obj).map(([k, v]) => {
    if (v === null || v === undefined) return `${pad}${k}: null`;
    if (typeof v === 'string') return `${pad}${k}: ${JSON.stringify(v)}`;
    if (typeof v === 'number' || typeof v === 'boolean') return `${pad}${k}: ${v}`;
    if (Array.isArray(v)) {
      if (!v.length) return `${pad}${k}: []`;
      return `${pad}${k}:\n` + v.map(item => dumpListItem(item, indent + 1)).join('\n');
    }
    return `${pad}${k}:\n` + dumpObject(v, indent + 1);
  }).join('\n');
}

function dumpListItem(item, indent) {
  const pad = '  '.repeat(indent);
  const keys = Object.keys(item);
  return keys.map((k, idx) => {
    const v = item[k];
    const prefix = idx === 0 ? `${pad}- ` : `${pad}  `;
    if (v !== null && typeof v === 'object') {
      if (Array.isArray(v) && !v.length) return `${prefix}${k}: []`;
      return `${prefix}${k}:\n` + (Array.isArray(v)
        ? v.map(x => dumpListItem(x, indent + 2)).join('\n')
        : dumpObject(v, indent + 2));
    }
    const scalar = typeof v === 'string' ? JSON.stringify(v) : v;
    return `${prefix}${k}: ${scalar}`;
  }).join('\n');
}

function parseYaml(text) {
  const rawLines = String(text).split(/\r?\n/);
  const lines = [];
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (/^\s*$/.test(raw) || /^\s*#/.test(raw)) continue;
    const indent = raw.match(/^ */)[0].length;
    lines.push({ indent, content: raw.slice(indent), line: i + 1 });
  }
  if (!lines.length) throw new Error('YAML is empty');
  const { value, next } = parseBlock(lines, 0, lines[0].indent);
  if (next !== lines.length) throw new Error(`YAML parse stopped at line ${lines[next].line}`);
  return value;
}

function isListItem(content) {
  return content === '-' || content.startsWith('- ');
}

function parseBlock(lines, start, indent) {
  if (start >= lines.length) return { value: null, next: start };
  const first = lines[start];
  if (first.indent !== indent) throw new Error(`YAML indent error at line ${first.line}`);
  if (isListItem(first.content)) return parseList(lines, start, indent);
  return parseMap(lines, start, indent);
}

function parseMap(lines, start, indent) {
  const obj = {};
  let i = start;
  while (i < lines.length && lines[i].indent === indent) {
    if (isListItem(lines[i].content)) break;
    const { key, rest } = splitKey(lines[i].content, lines[i].line);
    i++;
    if (rest !== null) {
      obj[key] = parseScalar(rest, lines[i - 1].line);
    } else if (i < lines.length && lines[i].indent > indent) {
      const nested = parseBlock(lines, i, lines[i].indent);
      obj[key] = nested.value;
      i = nested.next;
    } else if (i < lines.length && lines[i].indent === indent && isListItem(lines[i].content)) {
      const nested = parseList(lines, i, indent);
      obj[key] = nested.value;
      i = nested.next;
    } else {
      obj[key] = null;
    }
  }
  return { value: obj, next: i };
}

function parseList(lines, start, indent) {
  const arr = [];
  let i = start;
  while (i < lines.length && lines[i].indent === indent && isListItem(lines[i].content)) {
    const rest = lines[i].content === '-' ? '' : lines[i].content.slice(2);
    const lineNo = lines[i].line;
    i++;
    const extra = [];
    while (i < lines.length && lines[i].indent > indent) {
      extra.push(lines[i]);
      i++;
    }
    if (rest === '') {
      if (!extra.length) { arr.push(null); continue; }
      arr.push(parseBlock(extra, 0, extra[0].indent).value);
    } else if (looksLikeMapPair(rest)) {
      const combined = [{ indent: indent + 2, content: rest, line: lineNo }, ...extra];
      arr.push(parseBlock(combined, 0, indent + 2).value);
    } else {
      if (extra.length) throw new Error(`YAML extra nested content after scalar at line ${lineNo}`);
      arr.push(parseScalar(rest, lineNo));
    }
  }
  return { value: arr, next: i };
}

function splitKey(content, line) {
  const m = content.match(/^([^:\s][^:]*?):\s*(.*)$/);
  if (!m) throw new Error(`YAML expected key: value at line ${line}`);
  const rest = m[2];
  return { key: m[1], rest: rest === '' ? null : rest };
}

function looksLikeMapPair(s) {
  return /^[^:\s][^:]*:\s*/.test(s);
}

function parseScalar(raw, line) {
  const s = stripUnquotedComment(raw);
  if (s === '[]') return [];
  if (s === '{}') return {};
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  if (s.startsWith('"')) return parseDoubleQuoted(s, line);
  if (s.startsWith("'")) return parseSingleQuoted(s, line);
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) return Number(s);
  return s;
}

function stripUnquotedComment(s) {
  if (s.startsWith('"') || s.startsWith("'")) return s;
  const i = s.indexOf(' #');
  return (i >= 0 ? s.slice(0, i) : s).trim();
}

function parseDoubleQuoted(s, line) {
  if (s.length < 2 || !s.endsWith('"')) throw new Error(`YAML unterminated string at line ${line}`);
  try { return JSON.parse(s); }
  catch (e) { throw new Error(`YAML string at line ${line}: ${e.message}`); }
}

function parseSingleQuoted(s, line) {
  if (s.length < 2 || !s.endsWith("'")) throw new Error(`YAML unterminated string at line ${line}`);
  return s.slice(1, -1).replace(/''/g, "'");
}

function exportEntries(entries, includeIds = true) {
  function itemFields(item) {
    const fields = {};
    if (includeIds && item.id != null) fields.id = item.id;
    fields.description = item.description;
    fields.weight = Number(item.weight);
    return fields;
  }
  return entries.map(entry => {
    if (entry.type === 'item') return { type: 'item', ...itemFields(entry) };
    const node = { type: entry.type };
    if (includeIds && entry.id != null) node.id = entry.id;
    node.description = entry.description;
    node.mutually_exclusive = entry.mutually_exclusive;
    node.items = entry.items.map(itemFields);
    return node;
  });
}

function exportDoc(page) {
  return {
    schema_version: 2,
    source: { course_id: page.courseId, assignment_id: page.assignmentId, exported_at: new Date().toISOString(), gradescope_url: page.gradescopeUrl },
    questions: page.leaves.map(q => ({ id: q.id, outline_key: q.outline_key, title: q.title,
      points: q.points, settings: { ...q.settings }, entries: exportEntries(q.entries) })),
  };
}

function nodesOf(entries) {
  const nodes = [];
  entries.forEach((node, position) => {
    const key = `entry:${position}`;
    nodes.push({ key, node, position, parentKey: null, label: `r${position + 1}` });
    if (node.type === 'group') node.items.forEach((child, childPosition) => {
      nodes.push({ key: `${key}:${childPosition}`, node: { ...child, type: 'item' }, position: childPosition,
        parentKey: key, label: `r${position + 1}.${childPosition + 1}` });
    });
  });
  return nodes;
}

function validateEntries(entries, live, label) {
  if (!Array.isArray(entries)) throw new Error(`${label}: entries must be a list`);
  const known = {
    item: new Set(nodesOf(live.entries).filter(r => r.node.type === 'item').map(r => r.node.id)),
    group: new Set(live.entries.filter(r => r.type === 'group').map(r => r.id)),
  };
  const seen = { item: new Set(), group: new Set() };
  function validate(node, type) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw new Error(`${label}: ${type} must be a mapping`);
    if (typeof node.description !== 'string' || (type === 'item' && !node.description.trim())) throw new Error(`${label}: ${type} description must be text${type === 'item' ? ' and non-empty' : ''}`);
    if (Object.hasOwn(node, 'id')) {
      if (!Number.isSafeInteger(node.id) || node.id < 1 || !known[type].has(node.id)) throw new Error(`${label}: unknown ${type} id ${node.id}`);
      if (seen[type].has(node.id)) throw new Error(`${label}: duplicate ${type} id ${node.id}`);
      seen[type].add(node.id);
    }
    const result = { type };
    if (Object.hasOwn(node, 'id')) result.id = node.id;
    result.description = node.description;
    if (type === 'item') {
      if (typeof node.weight !== 'number' || !Number.isFinite(node.weight)) throw new Error(`${label}: item weight must be a number`);
      result.weight = node.weight;
    } else {
      if (typeof node.mutually_exclusive !== 'boolean') throw new Error(`${label}: group mutually_exclusive must be a boolean`);
      if (!Array.isArray(node.items)) throw new Error(`${label}: group items must be a list`);
      result.mutually_exclusive = node.mutually_exclusive;
      result.items = node.items.map(item => {
        if (item?.type != null && item.type !== 'item') throw new Error(`${label}: groups contain scoring items`);
        const { type: ignored, ...child } = validate(item, 'item');
        return child;
      });
    }
    return result;
  }
  return entries.map(node => {
    if (node?.type !== 'item' && node?.type !== 'group') throw new Error(`${label}: entry type must be item or group`);
    return validate(node, node.type);
  });
}

function orderShape(entries) {
  return entries.map(e => e.type === 'item' ? ['item', e.id] : ['group', e.id, e.items.map(i => i.id)]);
}

function planDoc(page, doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('YAML root must be a mapping');
  if (doc.schema_version == null) {
    throw new Error('This is not a GS Assist rubric file (no schema_version). Use Download YAML to get one to edit.');
  }
  const version = Number(doc.schema_version);
  if (version !== 1 && version !== 2) throw new Error(`Unsupported schema_version: ${doc.schema_version}`);
  for (const [key, current] of [['course_id', page.courseId], ['assignment_id', page.assignmentId]]) {
    if (doc.source?.[key] != null && Number(doc.source[key]) !== current) throw new Error(`YAML ${key} does not match this page`);
  }
  if (!Array.isArray(doc.questions)) throw new Error('questions must be a list');
  const byId = new Map(page.leaves.map(q => [q.id, q]));
  const seenQuestions = new Set();
  return doc.questions.map(q => {
    if (!Number.isSafeInteger(q?.id) || seenQuestions.has(q.id)) throw new Error(`Invalid or duplicate question id: ${q?.id}`);
    seenQuestions.add(q.id);
    const live = byId.get(q.id);
    if (!live) throw new Error(`Question ${q.id} is not on this page`);
    const label = live.outline_key;
    const settings = q.settings;
    if (!settings || !['positive', 'negative'].includes(settings.scoring) || typeof settings.floor !== 'boolean' || typeof settings.ceiling !== 'boolean') throw new Error(`${label}: scoring, floor and ceiling settings are required`);
    let raw;
    if (version === 1) {
      if (live.entries.some(e => e.type === 'group')) throw new Error(`${label}: v1 omits group data. Export v2 before editing a grouped rubric.`);
      raw = (q.items ?? []).map(item => ({ type: 'item', description: item?.description, weight: item?.weight }));
    } else raw = q.entries;
    let target = validateEntries(raw, live, label);
    if (version === 1 && JSON.stringify(exportEntries(live.entries, false)) === JSON.stringify(exportEntries(target, false))) target = exportEntries(live.entries);
    const nodes = nodesOf(target);
    const oldNodes = nodesOf(live.entries);
    const oldItems = new Map(oldNodes.filter(r => r.node.type === 'item').map(r => [r.node.id, r]));
    const oldGroups = new Map(oldNodes.filter(r => r.node.type === 'group').map(r => [r.node.id, r]));
    const targetGroupIds = new Set(nodes.filter(r => r.node.type === 'group').map(r => r.node.id));
    const targetItemIds = new Set(nodes.filter(r => r.node.type === 'item').map(r => r.node.id));
    const ops = [];
    for (const row of nodes.filter(r => r.node.type === 'group' && r.node.id == null)) ops.push({ ...row, kind: 'create-group' });
    for (const row of nodes.filter(r => r.node.type === 'item' && r.node.id == null)) ops.push({ ...row, kind: 'create-item' });
    for (const row of nodes.filter(r => r.node.type === 'group' && r.node.id != null)) {
      const old = oldGroups.get(row.node.id).node;
      if (old.description !== row.node.description || old.mutually_exclusive !== row.node.mutually_exclusive) ops.push({ ...row, kind: 'update-group' });
    }
    for (const row of nodes.filter(r => r.node.type === 'item' && r.node.id != null)) {
      const old = oldItems.get(row.node.id);
      const oldParent = old.parentKey == null ? null : oldNodes.find(r => r.key === old.parentKey).node.id;
      const newParent = row.parentKey == null ? null : nodes.find(r => r.key === row.parentKey).node.id;
      if (old.node.description !== row.node.description || Number(old.node.weight) !== row.node.weight || oldParent !== newParent || (row.parentKey != null && newParent == null)) {
        ops.push({ ...row, kind: 'update-item', moved: oldParent !== newParent || (row.parentKey != null && newParent == null) });
      }
    }
    const removedGroups = oldNodes.filter(r => r.node.type === 'group' && !targetGroupIds.has(r.node.id));
    const removedGroupIds = new Set(removedGroups.map(r => r.node.id));
    for (const row of oldNodes.filter(r => r.node.type === 'item' && !targetItemIds.has(r.node.id))) {
      const parentId = row.parentKey == null ? null : oldNodes.find(r => r.key === row.parentKey).node.id;
      if (!removedGroupIds.has(parentId)) ops.push({ ...row, kind: 'delete-item' });
    }
    for (const row of removedGroups) ops.push({ ...row, kind: 'delete-group', childCount: row.node.items.filter(i => !targetItemIds.has(i.id)).length });
    if (JSON.stringify(orderShape(live.entries)) !== JSON.stringify(orderShape(target))) ops.push({ kind: 'order', label: 'Final item/group order' });
    const settingsChanges = ['scoring', 'ceiling', 'floor'].filter(key => live.settings[key] !== settings[key]).map(key => `${key}: ${live.settings[key]} → ${settings[key]}`);
    if (settingsChanges.length) ops.push({ kind: 'settings', label: settingsChanges.join('; ') });
    return { id: q.id, label, live, target, nodes, settings: { scoring: settings.scoring, ceiling: settings.ceiling, floor: settings.floor }, ops, kind: ops.length ? 'update' : 'unchanged' };
  });
}

function operationLabel(op) {
  const action = op.moved ? 'update/move item' : op.kind.replaceAll('-', ' ');
  const node = op.node;
  return `${action}: ${op.label}${node ? ` — ${node.description}${node.id != null ? ` (id ${node.id})` : ''}` : ''}${op.childCount ? `; deletes ${op.childCount} child item(s)` : ''}`;
}

async function applyPlans(plans, api, readPage, onProgress) {
  const completed = [];
  const resolved = new Map();
  let active = '';
  try {
    for (const plan of plans) {
      const urls = plan.live.urls;
      const ids = new Map(plan.nodes.filter(row => row.node.id != null).map(row => [row.key, row.node.id]));
      const parentId = row => row.parentKey == null ? null : ids.get(row.parentKey);
      for (const op of plan.ops) {
        active = `${plan.label}: ${operationLabel(op)}`;
        onProgress(active);
        const node = op.node;
        switch (op.kind) {
          case 'create-group': {
            const result = await api(urls.create_group_with_items, 'POST', { rubric_item_group: { description: node.description, mutually_exclusive: node.mutually_exclusive }, rubric_items: [] });
            if (!Number.isSafeInteger(result?.rubric_item_group?.id)) throw new Error('Create group response is missing its id');
            ids.set(op.key, result.rubric_item_group.id);
            break;
          }
          case 'create-item': {
            const result = await api(urls.rubric_item, 'POST', { rubric_item: { description: node.description, weight: String(node.weight), group_id: parentId(op) } });
            if (!Number.isSafeInteger(result?.id)) throw new Error('Create item response is missing its id');
            ids.set(op.key, result.id);
            break;
          }
          case 'update-group':
            await api(`${urls.rubric_item_groups}/${node.id}`, 'PUT', { description: node.description, mutually_exclusive: node.mutually_exclusive });
            break;
          case 'update-item':
            await api(`${urls.rubric_item}/${node.id}`, 'PUT', { description: node.description, weight: String(node.weight), group_id: parentId(op) });
            break;
          case 'delete-item': await api(`${urls.rubric_item}/${node.id}`, 'DELETE'); break;
          case 'delete-group': await api(`${urls.rubric_item_groups}/${node.id}`, 'DELETE'); break;
          case 'order': {
            const positions = { rubric_items: {}, rubric_item_groups: {} };
            for (const row of plan.nodes) positions[row.node.type === 'group' ? 'rubric_item_groups' : 'rubric_items'][ids.get(row.key)] = { position: row.position };
            await api(urls.update_rubric_entries, 'PATCH', { question_id: plan.id, ...positions });
            break;
          }
          case 'settings':
            await api(urls.save_grading_options, 'POST', { question: { id: plan.id, scoring_type: plan.settings.scoring, ceiling: plan.settings.ceiling ? '1' : '0', floor: plan.settings.floor ? '1' : '0' } });
            break;
          default: throw new Error(`Unknown rubric operation: ${op.kind}`);
        }
        completed.push(active);
      }
      resolved.set(plan.id, ids);
    }
    active = 'Confirm saved rubric';
    onProgress(active);
    const page = await readPage();
    for (const plan of plans) {
      const ids = resolved.get(plan.id);
      const target = plan.target.map((node, index) => {
        const entry = { ...node, id: ids.get(`entry:${index}`) };
        if (node.type === 'group') entry.items = node.items.map((child, childIndex) => ({ ...child, id: ids.get(`entry:${index}:${childIndex}`) }));
        return entry;
      });
      const actual = page.leaves.find(q => q.id === plan.id);
      if (!actual || JSON.stringify(exportEntries(actual.entries)) !== JSON.stringify(exportEntries(target)) || ['scoring', 'ceiling', 'floor'].some(key => actual.settings[key] !== plan.settings[key])) throw new Error(`${plan.label}: saved rubric does not match the operation plan`);
    }
    return page;
  } catch (err) {
    console.error('[GS Assist] Rubric write', { completed, failed: active }, err);
    const failure = new Error(`${err.message}\nCompleted ${completed.length} operation(s).\n${completed.join('\n')}\nFailed: ${active}`);
    failure.cause = err;
    throw failure;
  }
}

root.gsaRubricEdit = Object.freeze({ exportEntries, exportDoc, planDoc, operationLabel, applyPlans, dumpYaml, parseYaml });
})(globalThis);
