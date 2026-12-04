'use strict';

(function (root) {

function valueKey(value) {
  return value == null ? '' : String(value);
}

function orderedCopy(items) {
  return items
    .map((item, originalIndex) => ({ item, originalIndex }))
    .sort((a, b) => {
      const ap = Number(a.item?.position);
      const bp = Number(b.item?.position);
      const aFinite = Number.isFinite(ap);
      const bFinite = Number.isFinite(bp);
      if (aFinite && bFinite && ap !== bp) return ap - bp;
      if (aFinite !== bFinite) return aFinite ? -1 : 1;
      return a.originalIndex - b.originalIndex;
    })
    .map(entry => entry.item);
}

function buildIndex(items, groups = [], question = {}) {
  if (!Array.isArray(items)) throw new Error('rubric_items must be an array');
  if (!Array.isArray(groups)) throw new Error('rubric_item_groups must be an array');

  const groupById = new Map();
  const itemIds = new Set();
  for (const group of groups) {
    const id = Number(group.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('rubric group is missing its id');
    if (groupById.has(valueKey(id))) throw new Error(`Duplicate rubric group id: ${id}`);
    if (typeof group.mutually_exclusive !== 'boolean') throw new Error(`rubric group ${id} is missing its selection rule`);
    groupById.set(valueKey(id), { ...group, id, type: 'group', items: [] });
  }
  const top = [...groupById.values()];
  for (const item of items) {
    const id = Number(item?.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('rubric item is missing its id');
    if (itemIds.has(id)) throw new Error(`Duplicate rubric item id: ${id}`);
    itemIds.add(id);
    const leaf = { ...item, id, type: 'item', description: item.description ?? '' };
    if (item.group_id == null) top.push(leaf);
    else {
      const parent = groupById.get(valueKey(item.group_id));
      if (!parent) throw new Error(`Rubric item ${id} refers to unknown group ${item.group_id}`);
      parent.items.push(leaf);
    }
  }
  const leaves = [];
  const indexedGroups = [];
  const groupKeys = 'QWERTYUIOP';
  const entries = orderedCopy(top).map((entry, index) => {
    const ordinal = index + 1;
    const label = ordinal <= 10 ? String(ordinal % 10) : null;
    function leaf(item, childIndex) {
      const child = childIndex == null ? null : childIndex + 1;
      const result = {
        type: 'item', id: item.id, position: item.position,
        group_id: item.group_id ?? null,
        ref: `r${ordinal}${child == null ? '' : '.' + child}`,
        weight: item.weight, description: item.description,
        group_ref: child == null ? null : `g${ordinal}`,
        ui_label: child == null ? label : (label && groupKeys[childIndex] ? `${label}·${groupKeys[childIndex]}` : null),
      };
      leaves.push(result);
      return result;
    }
    if (entry.type === 'item') return leaf(entry);
    const group = {
      type: 'group', id: entry.id, position: entry.position,
      ref: `g${ordinal}`, ui_label: label,
      description: entry.description ?? '', mutually_exclusive: entry.mutually_exclusive,
      items: orderedCopy(entry.items).map((item, childIndex) => leaf(item, childIndex)),
    };
    indexedGroups.push(group);
    return group;
  });
  function semantic(entry) {
    if (entry.type === 'item') return { type: 'item', id: entry.id, weight: Number(entry.weight), description: entry.description };
    return { type: 'group', id: entry.id, description: entry.description,
      mutually_exclusive: entry.mutually_exclusive, items: entry.items.map(semantic) };
  }
  return {
    entries, items: leaves, groups: indexedGroups,
    signature: JSON.stringify({ question: {
      id: question.id ?? null, weight: question.weight == null ? null : Number(question.weight),
      scoring_type: question.scoring_type ?? null, ceiling: question.ceiling ?? null, floor: question.floor ?? null,
    }, entries: entries.map(semantic) }),
  };
}

function resolveRubricStates(states, rubricItems) {
  if (!Array.isArray(rubricItems)) throw new Error('rubric index is missing');
  if (!states || typeof states !== 'object' || Array.isArray(states)) throw new Error('rubric must be an object');
  const known = new Set(rubricItems.map(item => item.ref));
  const unknown = Object.keys(states).filter(ref => !known.has(ref));
  if (unknown.length) throw new Error(`Unknown rubric refs: ${unknown.join(', ')}`);
  const missing = rubricItems.filter(item => !Object.hasOwn(states, item.ref)).map(item => item.ref);
  if (missing.length) throw new Error(`Missing rubric refs: ${missing.join(', ')}`);
  const invalid = rubricItems.filter(item => states[item.ref] !== 'ON' && states[item.ref] !== 'OFF').map(item => item.ref);
  if (invalid.length) throw new Error(`Rubric refs need ON or OFF: ${invalid.join(', ')}`);
  return {
    rubric: Object.fromEntries(rubricItems.map(item => [item.ref, states[item.ref]])),
    applied_ids: rubricItems.filter(item => states[item.ref] === 'ON').map(item => item.id),
  };
}

function statesFromAppliedIds(appliedIds, rubricItems) {
  if (!Array.isArray(appliedIds)) throw new Error('applied_ids must be an array');
  if (!Array.isArray(rubricItems)) throw new Error('rubric index is missing');
  const applied = new Set(appliedIds.map(Number));
  const known = new Set(rubricItems.map(item => item.id));
  const unknown = [...applied].filter(id => !known.has(id));
  if (unknown.length) throw new Error(`Unknown rubric item ids: ${unknown.join(', ')}`);
  return Object.fromEntries(rubricItems.map(item => [item.ref, applied.has(item.id) ? 'ON' : 'OFF']));
}

root.gsaRubricRefs = Object.freeze({
  buildIndex,
  resolveRubricStates,
  statesFromAppliedIds,
});

})(globalThis);
