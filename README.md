# GS Assist

A Chrome extension that helps graders on Gradescope. It reads the current submission (page images, PDFs and code files), asks an AI model to apply the question's rubric, and writes the proposed rubric items, point adjustment and student comment back to the page for you to review.

GS Assist is an independent project. It is not affiliated with or endorsed by Gradescope or Turnitin.

## What it does

On a question's **Grade Submission** page, a small panel offers:

- **Grade with AI**: sends the rubric, your question text, reference solution and grading instructions, plus the selected pages and files, to the model. The returned decision is applied to the page; when the page already has grading, you choose which changes to keep.
- **Ask**: a conversation about the current submission. Ask why an item was applied, or ask for a regrade; a proposed regrade always waits for your review.
- **Rubric**: copies the rubric and your notes as plain text.
- **Full auto**: after a successful grade, continues to the next ungraded submission.

On an assignment's **Create Rubric** page, the panel exports all rubrics to YAML, shows a per-question preview of an edited YAML file, and applies it.

Pages are selected in the panel (click or drag across thumbnails; hover to preview). PDFs are rendered to images locally, and code files (`.R`, `.py`, `.Rmd`, `.txt`, …) are sent as text.

## Install

1. Download this repository (Code → Download ZIP) and unzip it, or `git clone` it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the folder.
3. Open the extension's **Options** (the ⚙ in the panel) and set up a provider.

Requires Chrome 116 or later. After pulling a new version, click **Reload** on the extension card and refresh Gradescope.

## Providers

| Provider | Setup |
|---|---|
| llama.cpp | Runs on your own machine. Enter your server's API base, e.g. `http://localhost:8080/v1/`, and add the model id it serves. Saving asks Chrome for permission to reach that address. |
| OpenRouter | Paste an API key. Models are listed by OpenRouter id, e.g. `openai/gpt-6-luna`. |
| DeepSeek | Paste an API key and add the model ids you use. |

In Options you can also edit the shared system prompt, the student comment style, and each model's thinking levels. **Check models** confirms the configured ids exist.

## Privacy

- Student work you grade is sent to the model you configure. With a local llama.cpp server it never leaves your machine; with OpenRouter or DeepSeek it goes to that service, so make sure your institution allows that first.
- API keys and settings are stored in this browser's extension storage and are sent only to the provider's own API.
- Question text, reference solutions and instructions you type are stored locally per question and assignment.

## Development

There is no build step: the folder is the extension. Tests use Node's built-in runner:

```sh
node --test "tests/*.test.js"
```

## License

MIT, see [LICENSE](LICENSE). `vendor/pdfjs.js` and `vendor/standard_fonts/` come from [pdf.js](https://github.com/mozilla/pdf.js) 6.1.200 (Apache-2.0, see `vendor/LICENSE_PDFJS`; font licenses in `vendor/standard_fonts/`).
