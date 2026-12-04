'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'evidence.js'), 'utf8');
const context = { globalThis: null };
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'evidence.js' });
const evidence = context.gsaEvidence;

test('pagesFromProps drops placeholder pages independently of missing ids', () => {
  const pages = evidence.pagesFromProps({
    pages: [
      { missing_placeholder: true, type: 'Error', id: 99, url: 'missing.png' },
      { type: 'Page', id: 7, number: 2, selected: true, url: 'page-2.png' },
    ],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(pages)), [{
    key: 'Page:7',
    url: 'page-2.png',
    thumb: 'page-2.png',
    n: 2,
    assigned: true,
    origin: 'gradescope',
  }]);
});

test('exam layout drives assignment and selection even when selected is null', () => {
  const props = {
    assignment: { id: 100 },
    assignment_submission: { id: 2000 },
    question: { parameters: { crop_rect_list: [
      { page_number: 4 }, { page_number: 4 }, { page_number: 6 },
    ] } },
    pages: [1, 4, 6].map(n => ({
      type: 'Page', id: 100 + n, number: n, selected: null, url: `page-${n}.jpg`,
    })),
  };
  const pages = evidence.pagesFromProps(props);
  assert.deepEqual(evidence.thumbnailPagesFrom(pages).map(p => p.n), [4, 6]);
  const initial = evidence.reconcileSelection([], [], pages, p => p.assigned);
  assert.deepEqual([...initial.selected], ['Page:104', 'Page:106']);
  assert.equal(evidence.selectionMemoryIdentityFromProps(props), null);

  const refreshed = evidence.reconcileSelection(
    ['Page:101', 'Page:104'], initial.seen, pages, p => p.assigned,
  );
  assert.deepEqual([...refreshed.selected], ['Page:101', 'Page:104']);

  const nextQuestion = evidence.pagesFromProps({
    ...props, question: { parameters: { crop_rect_list: [{ page_number: 1 }] } },
  });
  assert.deepEqual([...evidence.reconcileSelection(
    [], [], nextQuestion, p => p.assigned,
  ).selected], ['Page:101']);
});

test('student-matched homework pages win over the template crop layout', () => {
  const pages = evidence.pagesFromProps({
    question: { parameters: { crop_rect_list: [{ page_number: 1 }] } },
    pages: [1, 2, 3, 4].map(n => ({
      type: 'Page', id: 100 + n, number: n, selected: n === 3, url: `page-${n}.jpg`,
    })),
  });
  assert.deepEqual(evidence.thumbnailPagesFrom(pages).map(p => p.n), [3]);
});

test('image-upload homework pages without numbers use array order and selected', () => {
  const props = {
    question: { parameters: { crop_rect_list: [{ page_number: 1 }] } },
    pages: [1, 2, 3, 4, 5].map(i => ({
      type: 'ImageAttachment', id: 500 + i, selected: i === 3, url: `img-${i}.jpg`,
    })),
  };
  const pages = evidence.pagesFromProps(props);
  assert.deepEqual(pages.map(p => p.n), [1, 2, 3, 4, 5]);
  assert.deepEqual(evidence.thumbnailPagesFrom(pages).map(p => p.key), ['ImageAttachment:503']);
  assert.equal(evidence.selectionMemoryIdentityFromProps(props), null);
});

test('assigned homework skips cross-question memory; project evidence keeps it', () => {
  const props = {
    assignment: { id: 10 }, assignment_submission: { id: 20 },
    pages: [{ type: 'Page', id: 3, number: 1, selected: true, url: 'page.jpg' }],
  };
  assert.equal(evidence.pagesFromProps(props)[0].assigned, true);
  assert.equal(evidence.selectionMemoryIdentityFromProps(props), null);
  const project = { ...props, pages: [{ ...props.pages[0], selected: null }] };
  assert.deepEqual(JSON.parse(JSON.stringify(evidence.selectionMemoryIdentityFromProps(project))), {
    assignmentId: 10, assignmentSubmissionId: 20,
  });
});

test('exam layout reports a missing mapped page explicitly', () => {
  assert.throws(() => evidence.pagesFromProps({
    question: { parameters: { crop_rect_list: [{ page_number: 4 }] } },
    pages: [{ type: 'Page', id: 1, number: 1, url: 'page.jpg' }],
  }), /Assigned page 4 is missing/);
});

test('files classify extensions independently of content_type', () => {
  const files = evidence.filesFromProps({ files: [
    { id: 10, path: 'src/hw2.R', content_type: 'application/octet-stream', url: 'https://s3.test/10?sig=one' },
    { id: 11, path: 'hw2.pdf', content_type: 'text/plain', url: 'https://s3.test/11?sig=one' },
    { id: 12, path: 'answers.zip', url: 'https://s3.test/12?sig=one' },
  ] });
  assert.deepEqual(files.map(file => [file.key, file.kind, file.name]), [
    ['file:10', 'text', 'hw2.R'],
    ['file:11', 'pdf', 'hw2.pdf'],
    ['file:12', 'unused', 'answers.zip'],
  ]);
});

test('product context fingerprint ignores signed URL rotation', () => {
  const a = evidence.filesFromProps({ files: [{ id: 42, path: 'hw2.R', url: 'https://s3.test/42?sig=one' }] });
  const b = evidence.filesFromProps({ files: [{ id: 42, path: 'hw2.R', url: 'https://s3.test/42?sig=two' }] });
  assert.equal(
    evidence.contextFingerprint({ pages: [], files: a, systemPrompt: 'system' }),
    evidence.contextFingerprint({ pages: [], files: b, systemPrompt: 'system' }),
  );
});

test('changing comment style invalidates the grading conversation fingerprint', () => {
  assert.notEqual(
    evidence.contextFingerprint({ commentPrompt: 'Short errors.' }),
    evidence.contextFingerprint({ commentPrompt: 'Detailed feedback.' }),
  );
});

test('page labels drop the p. prefix and split file name from page number', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(evidence.pageLabels({
    origin: 'pdf', fileName: 'Course_hw_2.pdf', n: 3,
  }))), {
    display: 'Course_hw_2.pdf 3',
    source: 'Course_hw_2.pdf',
    thumbName: 'Course_hw_2',
    thumbNumber: '3',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(evidence.pageLabels({
    origin: 'file', fileName: 'Rplot05.png', n: 1,
  }))), {
    display: 'Rplot05.png',
    source: 'Rplot05.png',
    thumbName: 'Rplot05',
    thumbNumber: '',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(evidence.pageLabels({
    origin: 'gradescope', n: 2,
  }))), {
    display: 'Page 2',
    source: 'Page',
    thumbName: '',
    thumbNumber: '2',
  });
});

test('file and PDF pages are unassigned so mixed submissions keep every thumbnail', () => {
  const images = evidence.imagePagesFromFiles(evidence.filesFromProps({
    files: [{ id: 1, path: 'plot.png', url: 'https://s3.test/1' }],
  }));
  assert.equal(images[0].assigned, false);
  assert.equal(images[0].origin, 'file');
  const pages = [
    ...images,
    { key: 'pdf:3:1', origin: 'pdf', assigned: false },
    { key: 'pdf:3:2', origin: 'pdf', assigned: false },
  ];
  assert.deepEqual(evidence.thumbnailPagesFrom(pages).map(page => page.key), pages.map(page => page.key));
});

test('Gradescope assigned pages are the thumbnail strip when any exist', () => {
  const pages = [
    { key: 'Page:1', origin: 'gradescope', assigned: true },
    { key: 'file:1', origin: 'file', assigned: false },
    { key: 'pdf:3:1', origin: 'pdf', assigned: false },
  ];
  assert.deepEqual(evidence.thumbnailPagesFrom(pages).map(page => page.key), ['Page:1']);
});

test('stored selection restores empty choices and keeps auto-select when keys no longer exist', () => {
  assert.equal(evidence.restoreStoredSelection(null, ['pdf:1:1'], ['file:9']), null);
  assert.deepEqual(
    JSON.parse(JSON.stringify(evidence.restoreStoredSelection(
      { pageKeys: [], fileKeys: [] },
      ['pdf:1:1'],
      ['file:9'],
    ))),
    { pageKeys: [], fileKeys: [] },
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(evidence.restoreStoredSelection(
      { pageKeys: ['pdf:1:1', 'pdf:1:2'], fileKeys: ['file:9'] },
      ['pdf:1:1'],
      ['file:9'],
    ))),
    { pageKeys: ['pdf:1:1'], fileKeys: ['file:9'] },
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(evidence.restoreStoredSelection(
      { pageKeys: ['Page:old'], fileKeys: ['file:gone'] },
      ['Page:new'],
      ['file:9'],
    ))),
    { pageKeys: null, fileKeys: null },
  );
});

test('evidence selection replaces stale navigation items and keeps explicit page choices', () => {
  const first = evidence.reconcileSelection(
    [],
    [],
    [{ key: 'Page:1', assigned: true }],
    page => page.assigned,
  );
  assert.deepEqual([...first.selected], ['Page:1']);

  const next = evidence.reconcileSelection(
    first.selected,
    first.seen,
    [{ key: 'Page:2', assigned: true }],
    page => page.assigned,
  );
  assert.deepEqual([...next.selected], ['Page:2']);
  assert.deepEqual([...next.seen], ['Page:2']);

  const fileNext = evidence.reconcileSelection(
    ['file:9'],
    ['file:9'],
    [{ key: 'file:9', kind: 'unused' }, { key: 'file:10', kind: 'text' }],
    file => file.kind === 'text',
    file => file.kind === 'text',
  );
  assert.deepEqual([...fileNext.selected], ['file:10']);
});
