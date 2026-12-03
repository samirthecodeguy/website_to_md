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
  await waitFor(
    () => document.getElementById('copyMarkdownBtn').textContent === 'Copied',
    'copy feedback'
  );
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
  window.console.warn = () => {};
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
