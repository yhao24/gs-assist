'use strict';

(function (root) {

function formatWeight(weight, scoring) {
  const n = Number(weight) * (scoring === 'negative' ? -1 : 1);
  const body = Number.isInteger(n) ? n.toFixed(1) : String(n);
  if (n > 0 && !body.startsWith('+')) return '+' + body;
  return body;
}

function buildRubricBody(props) {
  const q = props.question;
  if (!q) throw new Error('question missing from props');
  const scoring = q.scoring_type;
  if (scoring !== 'positive' && scoring !== 'negative') {
    throw new Error(`unexpected scoring_type: ${scoring}`);
  }
  const index = props.rubric;
  if (!index) throw new Error('rubric snapshot missing');
  const lines = [];
  function renderItem(item, indent) {
    lines.push(`${indent}- ref=${item.ref} weight=${formatWeight(item.weight, scoring)}${item.ui_label ? ` ui=${item.ui_label}` : ''}`);
    lines.push(`${indent}  ${item.description}`);
  }
  for (const entry of index.entries) {
    if (entry.type === 'item') renderItem(entry, '');
    else {
      const ui = entry.ui_label ? ` ui=${entry.ui_label}` : '';
      const rule = entry.mutually_exclusive
        ? 'at most one child ON'
        : 'any of its children may be ON';
      lines.push(`- group=${entry.ref}${ui}: ${rule}`);
      lines.push(`  ${entry.description}`);
      for (const item of entry.items) renderItem(item, '  ');
    }
  }
  return {
    scoring,
    points: q.weight,
    body: lines.join('\n'),
    question: q,
    items: index.items,
    signature: index.signature,
  };
}

function buildContextText(props, {
  questionText = '',
  notes = '',
  reference = '',
} = {}) {
  const rubric = buildRubricBody(props);
  const parts = [];
  const qText = questionText.trim();
  if (qText) {
    parts.push('<question>', qText, '</question>', '');
  }
  parts.push(`<rubric scoring_type="${rubric.scoring}" points="${rubric.points}">`);
  parts.push(rubric.body);
  parts.push('</rubric>');
  const r = reference.trim();
  if (r) {
    parts.push('', '<reference_solution>', r, '</reference_solution>');
  }
  return {
    text: parts.join('\n'),
    notes: notes.trim(),
    question: rubric.question,
    items: rubric.items,
    signature: rubric.signature,
  };
}

function copyRubricText(props, questionText, reference, notes = '') {
  const built = buildContextText(props, { questionText, notes, reference });
  if (!built.notes) return built.text;
  return `${built.text}\n\n<grading_instructions>\n${built.notes}\n</grading_instructions>`;
}

root.gsaContext = Object.freeze({
  buildContextText,
  copyRubricText,
});

})(globalThis);
