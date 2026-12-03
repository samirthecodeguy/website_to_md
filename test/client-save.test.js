import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const html = await fs.readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const saveUtilsCode = await fs.readFile(new URL('../public/save-utils.js', import.meta.url), 'utf8');
const appCode = await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8');

const waitFor = async (predicate, label) => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

const jsonResponse = (data, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => data
});

const createDirectoryHandle = () => {
  const files = new Map();

  const makeFileHandle = () => ({
    createWritable: async () => ({
      write: async (data) => {
        if (typeof data === 'string') {
          files.set(makeFileHandle.currentName, data);
          return;
        }
        const bytes = Buffer.from(await data.arrayBuffer());
        files.set(makeFileHandle.currentName, bytes);
      },
      close: async () => {}
    })
  });

  const directoryHandle = {
    name: 'Downloads',
    getFileHandle: async (name) => {
      makeFileHandle.currentName = name;
      return makeFileHandle();
    },
    getDirectoryHandle: async (name, options) => {
      assert.equal(name, 'images');
      assert.equal(options.create, true);
      return {
        name,
        getFileHandle: async (filename) => {
          makeFileHandle.currentName = `${name}/${filename}`;
          return makeFileHandle();
        }
      };
    }
  };

  return { directoryHandle, files };
};

test('client saves markdown and images into the picked folder', async () => {
  const dom = new JSDOM(html, {
    url: 'http://localhost:3000/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const { window } = dom;
  const { document } = window;

  window.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {}
  });
  window.confirm = () => true;
  window.marked = { parse: (markdown) => `<p>${markdown}</p>` };
  window.DOMPurify = { sanitize: (value) => value };

  const requests = [];
  const imageBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const markdown = '# Converted article\n\nSaved from the browser.';

  window.fetch = async (url, options = {}) => {
    requests.push({ url, options });

    if (url === '/api/convert') {
      return jsonResponse({
        markdown,
        metadata: { title: 'My: Page', source: 'https://example.com/article' },
        conversionId: 'conversion-1',
        images: [{ status: 'fulfilled', originalUrl: 'https://example.com/pic.png', filename: 'pic.png' }]
      });
    }

    if (url === '/api/conversions/conversion-1/images/pic.png') {
      return {
        ok: true,
        status: 200,
        blob: async () => new window.Blob([imageBytes], { type: 'image/png' })
      };
    }

    if (url === '/api/history' && options.method === 'POST') {
      return jsonResponse({ entry: { id: 'history-1' } }, { status: 201 });
    }

    if (url === '/api/history') {
      return jsonResponse([]);
    }

    throw new Error(`Unexpected fetch: ${url}`);
  };

  window.eval(saveUtilsCode);
  window.eval(appCode);

  document.getElementById('urlInput').value = 'https://example.com/article';
  document.getElementById('convertForm').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );

  await waitFor(
    () => document.getElementById('editorView').classList.contains('active'),
    'editor view'
  );

  const filenameInput = document.getElementById('saveFilenameInput');
  assert.equal(filenameInput.value, 'My__Page.md');

  document.getElementById('markdownEditor').value = markdown;

  const { directoryHandle, files } = createDirectoryHandle();
  window.showDirectoryPicker = async () => directoryHandle;

  document.getElementById('editorSaveBtn').click();

  await waitFor(
    () => requests.some((request) => request.url === '/api/history' && request.options.method === 'POST'),
    'history POST'
  );

  assert.equal(files.get('My__Page.md'), markdown);
  assert.deepEqual(files.get('images/pic.png'), imageBytes);

  const historyRequest = requests.find(
    (request) => request.url === '/api/history' && request.options.method === 'POST'
  );
  const historyBody = JSON.parse(historyRequest.options.body);
  assert.equal(historyBody.filename, 'My__Page.md');
  assert.equal(historyBody.savePath, 'Downloads');
  assert.equal(historyBody.imageCount, 1);

  window.close();
});
