'use strict';

// Renders each page of a student PDF to a JPEG data URL, long edge 1600px.
async function rasterizePdf({ name, url }) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`File ${name} fetch failed: ${response.status}`);
  const task = pdfjsLib.getDocument({
    data: new Uint8Array(await response.arrayBuffer()),
    isEvalSupported: false,
    useSystemFonts: false,
    // Non-embedded standard fonts (Helvetica, Times, Symbol in R plots) come from
    // pdfjs-dist@6.1.200's standard_fonts; keep it in step with vendor/pdfjs.js.
    standardFontDataUrl: chrome.runtime.getURL('vendor/standard_fonts/'),
    stopAtErrors: true,
  });
  const pdf = await task.promise;
  const pages = [];
  try {
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1600 / Math.max(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const canvasContext = canvas.getContext('2d', { alpha: false });
      await page.render({ canvasContext, viewport, intent: 'print' }).promise;
      pages.push({ n, dataUrl: canvas.toDataURL('image/jpeg', 0.85) });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return pages;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'pdf-offscreen') return;
  rasterizePdf(msg)
    .then(pages => sendResponse({ ok: true, pages }))
    .catch(err => sendResponse({ ok: false, error: err.message }));
  return true;
});
