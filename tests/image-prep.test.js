'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'image-prep.js'), 'utf8');
const context = { globalThis: null };
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'image-prep.js' });

function rgba(width, height, fill) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = 255;
  }
  return data;
}

function fillRect(data, width, x0, y0, x1, y1, rgb) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const offset = (y * width + x) * 4;
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
    }
  }
}

test('white PDF margins crop to the ink bounding box plus padding', () => {
  const width = 300;
  const height = 500;
  const data = rgba(width, height, [255, 255, 255]);
  fillRect(data, width, 50, 100, 250, 200, [0, 0, 0]);
  assert.deepEqual(
    { ...context.gsaNearWhiteCropRect(width, height, data) },
    { x: 36, y: 86, width: 228, height: 128 },
  );
});

test('gray photo paper does not crop', () => {
  const width = 80;
  const height = 100;
  const data = rgba(width, height, [200, 198, 190]);
  fillRect(data, width, 10, 20, 40, 50, [40, 40, 40]);
  assert.deepEqual(
    { ...context.gsaNearWhiteCropRect(width, height, data) },
    { x: 0, y: 0, width, height },
  );
});
