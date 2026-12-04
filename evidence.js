'use strict';

(function (root) {

const TEXT_EXTENSIONS = Object.freeze(new Set([
  '.r', '.txt', '.csv', '.py', '.rmd', '.qmd', '.md', '.js', '.c', '.cpp', '.h', '.java', '.sql',
]));
const IMAGE_EXTENSIONS = Object.freeze(new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif',
]));

function basename(path) {
  const value = String(path || '');
  const parts = value.split(/[\\/]/);
  return parts[parts.length - 1] || value;
}

function extension(path) {
  const name = basename(path).toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot) : '';
}

// Classified by extension: Gradescope's content_type is often generic.
function fileKind(path) {
  const ext = extension(path);
  if (ext === '.pdf') return 'pdf';
  if (TEXT_EXTENSIONS.has(ext)) return 'text';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  return 'unused';
}

function filesFromProps(props) {
  const files = Array.isArray(props?.files) ? props.files : [];
  return files.map((file, index) => {
    if (!file || typeof file !== 'object') {
      throw new Error(`File ${index + 1} is not an object`);
    }
    const id = Number(file.id);
    if (!Number.isFinite(id)) throw new Error(`File ${index + 1} is missing its id`);
    const name = basename(file.path || file.name || `file-${id}`);
    return {
      key: `file:${id}`,
      id,
      name,
      path: String(file.path || file.name || name),
      url: typeof file.url === 'string' ? file.url : '',
      kind: fileKind(file.path || file.name || ''),
    };
  });
}

function hasStudentMatch(props) {
  if (!Array.isArray(props?.pages)) throw new Error('pages missing from grader props');
  return props.pages.some(page => page?.selected === true);
}

// Fixed-layout (exam) page numbers; used only when no page is student-matched,
// since homework questions also carry a template crop_rect_list.
function layoutPageNumbers(props) {
  if (hasStudentMatch(props)) return new Set();
  const rects = props.question?.parameters?.crop_rect_list;
  return new Set(Array.isArray(rects) ? rects.map(rect => Number(rect.page_number)) : []);
}

function selectionMemoryIdentityFromProps(props) {
  if (hasStudentMatch(props) || layoutPageNumbers(props).size) return null;
  const assignmentId = Number(props.assignment?.id);
  const assignmentSubmissionId = Number(props.assignment_submission?.id);
  if (!Number.isSafeInteger(assignmentId) || assignmentId < 1
    || !Number.isSafeInteger(assignmentSubmissionId) || assignmentSubmissionId < 1) {
    throw new Error('Evidence selection memory requires assignment and submission identity');
  }
  return { assignmentId, assignmentSubmissionId };
}

function pagesFromProps(props) {
  const studentMatched = hasStudentMatch(props);
  const layout = layoutPageNumbers(props);
  const pages = props.pages
    .map((page, index) => ({ page, index }))
    .filter(({ page }) => page && !page.missing_placeholder && page.id != null && page.url)
    .map(({ page, index }) => {
      // Image uploads (ImageAttachment) have no number; their array order is the page order.
      const n = page.number == null ? index + 1 : Number(page.number);
      if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Page ${page.id} is missing a valid page number`);
      return {
        key: `${page.type}:${page.id}`,
        url: page.url,
        thumb: page.thumb_url || page.url,
        n,
        assigned: studentMatched ? page.selected === true : layout.has(n),
        origin: 'gradescope',
      };
    })
    .sort((a, b) => a.n - b.n);
  for (const n of layout) {
    if (!pages.some(page => page.n === n && page.assigned)) {
      throw new Error(`Assigned page ${n} is missing from this submission`);
    }
  }
  return pages;
}

function imagePagesFromFiles(files, startNumber = 1) {
  let n = startNumber;
  return files
    .filter(file => file.kind === 'image')
    .map(file => ({
      key: file.key,
      url: file.url,
      thumb: file.url,
      n: n++,
      assigned: false,
      origin: 'file',
      fileName: file.name,
    }));
}

function pageLabels(page) {
  const fileName = (page?.origin === 'pdf' || page?.origin === 'file')
    ? (page.fileName || 'File')
    : '';
  const n = page?.origin === 'file' || page?.n == null ? '' : String(page.n);
  const stem = fileName
    ? (basename(fileName).replace(/\.[^.]+$/, '') || 'File')
    : '';
  return {
    display: fileName ? (n ? `${fileName} ${n}` : fileName) : `Page ${n}`.trim(),
    source: fileName || 'Page',
    thumbName: stem,
    thumbNumber: n,
  };
}

function thumbnailPagesFrom(allPages) {
  const assigned = allPages.filter(page => page.assigned);
  return assigned.length ? assigned : allPages;
}

function storedKeySelection(savedKeys, availableKeys) {
  if (!Array.isArray(savedKeys)) return null;
  if (!savedKeys.length) return [];
  const available = new Set(availableKeys);
  const remembered = savedKeys.filter(key => available.has(key));
  return remembered.length ? remembered : null;
}

function restoreStoredSelection(saved, availablePageKeys, availableFileKeys) {
  if (!saved) return null;
  return {
    pageKeys: storedKeySelection(saved.pageKeys, availablePageKeys),
    fileKeys: storedKeySelection(saved.fileKeys, availableFileKeys),
  };
}

function reconcileSelection(selectedKeys, seenKeys, items, shouldAutoSelect, shouldKeep = () => true) {
  const selected = new Set(selectedKeys);
  const seen = new Set(seenKeys);
  const now = new Set(items.map(item => item.key));
  for (const item of items) {
    if (!seen.has(item.key) && shouldAutoSelect(item)) selected.add(item.key);
  }
  for (const key of selected) {
    const item = items.find(candidate => candidate.key === key);
    if (!item || !shouldKeep(item)) selected.delete(key);
  }
  return { selected, seen: now };
}

function contextFingerprint({
  question = '',
  notes = '',
  reference = '',
  pages = [],
  files = [],
  rubricSignature = '',
  systemPrompt = '',
  commentPrompt = '',
} = {}) {
  return JSON.stringify({
    question,
    notes,
    reference,
    images: pages.map(item => item.key || item.url),
    files: files.map(file => file.id),
    rubricSignature,
    systemPrompt,
    commentPrompt,
  });
}

root.gsaEvidence = Object.freeze({
  filesFromProps,
  pagesFromProps,
  selectionMemoryIdentityFromProps,
  imagePagesFromFiles,
  pageLabels,
  thumbnailPagesFrom,
  restoreStoredSelection,
  reconcileSelection,
  contextFingerprint,
});

})(globalThis);
