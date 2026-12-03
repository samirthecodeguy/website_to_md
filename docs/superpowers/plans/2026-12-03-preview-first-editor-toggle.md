# Preview-first Editor Toggle and Copy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open the editor view in full-width preview mode, add a toggle that reveals the raw Markdown editor, and add a Copy button that copies the edited Markdown.

**Architecture:** Keep the existing split-pane markup. A `preview-only` class on `#splitPane` hides the left textarea and resizer so the preview fills the container. The toggle and copy controls live in the always-visible preview pane header. Copy uses `navigator.clipboard.writeText` with a hidden-textarea `document.execCommand('copy')` fallback.

**Tech Stack:** Vanilla browser JavaScript, HTML, CSS design tokens, `node:test`, JSDOM.

**Spec:** `docs/superpowers/specs/2026-12-03-preview-first-editor-toggle-design.md`

## Global Constraints

- Plain browser JavaScript; no new dependencies.
- Clipboard access may fail (insecure context, denied permission); fall back to a hidden textarea + `document.execCommand('copy')`, and show an error toast if both fail.
- Preserve dark/light theme tokens and accessibility rules from `.agents/AGENTS.md`.
- The resizer must not be draggable while the editor is hidden.
- Copy payload is always `markdownEditor.value` (the edited Markdown source).

## Review Focus

- Clipboard API denied: the fallback must still copy the Markdown.
- Both clipboard paths fail: the user sees an error toast, and the button does not claim success.
- A new conversion after opening the editor: the view resets to preview-only.
- Toggle state: `aria-pressed` and the button label must match what is visible.
- Copy timing: copy must use the current edited text, not the original conversion text.

---

### Task 1: Preview-only default and editor toggle

**Files:**
- Modify: `public/index.html:89-99`
- Modify: `public/index.css` (split-pane section, after `.pane-header`)
- Modify: `public/app.js` (split-pane section at the end, plus reset in the convert success handler)
- Test: `test/client-editor-ui.test.js` (create)

**Interfaces:**
- Produces: `setEditorOpen(open: boolean): void` in `public/app.js`, and DOM ids `editorToggleBtn` (preview header) and `splitPane` (existing).
- Produces: CSS contract `.split-pane-container.preview-only` hides `.pane-left` and `.resizer`.

- [ ] **Step 1: Write the failing toggle test**

Create `test/client-editor-ui.test.js` with the shared harness and the toggle test:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const html = await fs.readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const saveUtilsCode = await fs.readFile(new URL('../public/save-utils.js', import.meta.url), 'utf8');
const appCode = await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8');

const MARKDOWN = '# Converted article\n\nBody text.';

const waitFor = async (predicate, label) => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

const jsonResponse = (data) => ({
  ok: true,
  status: 200,
  json: async () => data
});

const createAppDom = () => {
  const dom = new JSDOM(html, {
    url: 'http://localhost:3000/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const { window } = dom;

  window.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {}
  });
  window.confirm = () => true;
  window.marked = { parse: (markdown) => `<p>${markdown}</p>` };
  window.DOMPurify = { sanitize: (value) => value };
  window.fetch = async (url) => {
    if (url === '/api/convert') {
      return jsonResponse({
        markdown: MARKDOWN,
        metadata: { title: 'Test Page', source: 'https://example.com/article' },
        conversionId: 'conversion-1',
        images: []
      });
    }
    if (url === '/api/history') return jsonResponse([]);
    throw new Error(`Unexpected fetch: ${url}`);
  };

  window.eval(saveUtilsCode);
  window.eval(appCode);
  return dom;
};

const submitConversion = (window, document, url = 'https://example.com/article') => {
  document.getElementById('urlInput').value = url;
  document.getElementById('convertForm').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );
};

const convert = async (window, document) => {
  submitConversion(window, document);
  await waitFor(
    () => document.getElementById('editorView').classList.contains('active'),
    'editor view'
  );
};

test('editor view opens preview-only and the toggle reveals the editor', async () => {
  const dom = createAppDom();
  const { window } = dom;
  const { document } = window;
  await convert(window, document);

  const splitPane = document.getElementById('splitPane');
  const toggle = document.getElementById('editorToggleBtn');

  assert.equal(splitPane.classList.contains('preview-only'), true);
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.equal(toggle.textContent, 'Edit');

  toggle.click();
  assert.equal(splitPane.classList.contains('preview-only'), false);
  assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  assert.equal(toggle.textContent, 'Hide editor');

  toggle.click();
  assert.equal(splitPane.classList.contains('preview-only'), true);
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');

  // A new conversion after opening the editor resets back to preview-only.
  toggle.click();
  submitConversion(window, document, 'https://example.com/second');
  await waitFor(
    () => toggle.getAttribute('aria-pressed') === 'false',
    'preview-only reset'
  );
  assert.equal(splitPane.classList.contains('preview-only'), true);

  window.close();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/client-editor-ui.test.js`
Expected: FAIL because `#editorToggleBtn` does not exist.

- [ ] **Step 3: Add the markup, styles, and toggle logic**

In `public/index.html`, start `#splitPane` in preview-only mode. Replace the right pane header with a labelled preview header containing the actions:

```html
<div class="split-pane-container preview-only" id="splitPane">
  <div class="pane pane-left" id="leftPane">
    <div class="pane-header">Editor (Raw MD)</div>
    <textarea id="markdownEditor" spellcheck="false" placeholder="Edit markdown here..."></textarea>
  </div>
  <div class="resizer" id="paneResizer"></div>
  <div class="pane pane-right" id="rightPane">
    <div class="pane-header">
      <span>Preview</span>
      <div class="pane-actions">
        <button
          id="editorToggleBtn"
          class="pane-action-btn"
          type="button"
          aria-pressed="false"
          aria-controls="leftPane"
          aria-label="Show Markdown editor"
        >Edit</button>
      </div>
    </div>
    <div class="preview-body markdown-body" id="markdownPreview"></div>
  </div>
</div>
```

In `public/index.css`, after `.pane-header`, add:

```css
.pane-actions {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
}

.pane-action-btn {
  background: none;
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  padding: var(--space-xxs) var(--space-sm);
  border-radius: var(--radius-sm);
  font-family: var(--font-sans);
  font-size: 0.8rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}

.pane-action-btn:hover {
  background-color: var(--color-accent-subtle);
  border-color: var(--color-accent);
}

.pane-action-btn:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}

.split-pane-container.preview-only .pane-left,
.split-pane-container.preview-only .resizer {
  display: none;
}

.split-pane-container.preview-only .pane-right {
  border-left: none;
}
```

In `public/app.js`, in the split-pane section at the end, add the toggle control and function:

```js
const editorToggleBtn = document.getElementById('editorToggleBtn');

const setEditorOpen = (open) => {
  splitPane.classList.toggle('preview-only', !open);
  editorToggleBtn.setAttribute('aria-pressed', String(open));
  editorToggleBtn.textContent = open ? 'Hide editor' : 'Edit';
  editorToggleBtn.setAttribute(
    'aria-label',
    open ? 'Hide Markdown editor' : 'Show Markdown editor'
  );
};

editorToggleBtn.addEventListener('click', () => {
  setEditorOpen(splitPane.classList.contains('preview-only'));
});
```

In the convert success handler, after `renderPreview();`, reset the view for each new conversion:

```js
setEditorOpen(false);
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/client-editor-ui.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/index.html public/index.css public/app.js test/client-editor-ui.test.js docs/superpowers/specs/2026-12-03-preview-first-editor-toggle-design.md
git commit -m "feat: open editor view in preview-only mode with toggle"
```

---

### Task 2: Copy rendered Markdown to the clipboard

**Files:**
- Modify: `public/index.html` (preview header actions)
- Modify: `public/app.js` (copy section after the toggle logic)
- Modify: `public/index.css` (pane action styles already cover the button; no new rule required)
- Test: `test/client-editor-ui.test.js` (append)

**Interfaces:**
- Consumes: `setEditorOpen(open)` and the `#markdownEditor` element from Task 1.
- Produces: DOM id `copyMarkdownBtn`, and `copyText(text: string): Promise<void>` plus `copyMarkdown(): Promise<void>` in `public/app.js`.

- [ ] **Step 1: Write the failing copy tests**

Append to `test/client-editor-ui.test.js`:

```js
test('copy button puts the edited markdown on the clipboard', async () => {
  const dom = createAppDom();
  const { window } = dom;
  const { document } = window;
  await convert(window, document);

  const writes = [];
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text) => writes.push(text) }
  });

  const edited = '# Edited title\n\nEdited body.';
  document.getElementById('markdownEditor').value = edited;
  document.getElementById('copyMarkdownBtn').click();

  await waitFor(() => writes.length === 1, 'clipboard write');
  assert.equal(writes[0], edited);
  assert.equal(document.getElementById('copyMarkdownBtn').textContent, 'Copied');

  window.close();
});

test('copy falls back when the Clipboard API is denied', async () => {
  const dom = createAppDom();
  const { window } = dom;
  const { document } = window;
  await convert(window, document);

  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async () => { throw new Error('denied'); } }
  });

  let fallbackValue = null;
  document.execCommand = (command) => {
    if (command !== 'copy') return false;
    fallbackValue = document.querySelector('textarea[readonly]')?.value ?? null;
    return true;
  };

  document.getElementById('markdownEditor').value = '# Fallback copy';
  document.getElementById('copyMarkdownBtn').click();

  await waitFor(() => fallbackValue === '# Fallback copy', 'fallback copy');
  assert.equal(fallbackValue, '# Fallback copy');

  window.close();
});

test('copy reports an error when no clipboard method works', async () => {
  const dom = createAppDom();
  const { window } = dom;
  const { document } = window;
  await convert(window, document);

  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: undefined
  });
  document.execCommand = () => false;

  document.getElementById('copyMarkdownBtn').click();

  await waitFor(
    () => {
      const toast = document.querySelector('.toast-error');
      return Boolean(toast && toast.textContent.toLowerCase().includes('clipboard'));
    },
    'error toast'
  );
  assert.equal(document.getElementById('copyMarkdownBtn').textContent, 'Copy');

  window.close();
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/client-editor-ui.test.js`
Expected: the two/three new copy tests FAIL because `#copyMarkdownBtn` does not exist.

- [ ] **Step 3: Add the copy button and handlers**

In `public/index.html`, add the Copy button beside the toggle in `.pane-actions`:

```html
<button
  id="copyMarkdownBtn"
  class="pane-action-btn"
  type="button"
  aria-label="Copy Markdown to clipboard"
>Copy</button>
```

In `public/app.js`, after the toggle logic, add:

```js
const copyMarkdownBtn = document.getElementById('copyMarkdownBtn');
const COPY_FEEDBACK_MS = 1500;
let copyFeedbackTimer;

const copyText = async (text) => {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (err) {
      console.warn('Clipboard API failed, trying fallback:', err);
    }
  }

  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', '');
  helper.style.position = 'fixed';
  helper.style.top = '-9999px';
  document.body.appendChild(helper);
  helper.select();
  const copied = document.execCommand('copy');
  helper.remove();

  if (!copied) throw new Error('Could not access the clipboard.');
};

const copyMarkdown = async () => {
  try {
    await copyText(markdownEditor.value);
    copyMarkdownBtn.textContent = 'Copied';
    clearTimeout(copyFeedbackTimer);
    copyFeedbackTimer = setTimeout(() => {
      copyMarkdownBtn.textContent = 'Copy';
    }, COPY_FEEDBACK_MS);
    showToast('Markdown copied to clipboard.');
  } catch (err) {
    showToast(err.message || 'Could not copy Markdown.', 'error');
  }
};

copyMarkdownBtn.addEventListener('click', copyMarkdown);
```

- [ ] **Step 4: Run the full test suite to verify it passes**

Run: `npm test`
Expected: all tests PASS, including the existing `client-save` test.

- [ ] **Step 5: Commit**

```bash
git add public/index.html public/app.js test/client-editor-ui.test.js
git commit -m "feat: copy edited markdown from preview header"
```

---

### Task 3: Manual browser verification

**Files:** none.

- [ ] **Step 1: Start the app**

Run: `npm start`
Expected: server starts and serves the app at `http://localhost:3000`.

- [ ] **Step 2: Check the preview-first flow**

Convert a page, confirm the preview fills the width with no editor or resizer visible, click **Edit**, confirm the split view and resizer return, and click **Hide editor** to return to full-width preview. Resize the window below 768px and confirm the stacked layout still works.

- [ ] **Step 3: Check copy and theme**

Click **Copy**, paste into a text editor, and confirm the edited Markdown (not the rendered HTML) appears. Confirm the toast appears and the button shows **Copied** briefly. Repeat in light and dark mode.

- [ ] **Step 4: Stop the server**

Stop the dev server process before finishing.
