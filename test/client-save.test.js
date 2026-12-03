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

const createDirectoryHandle = ({ failImagesDirectory = false } = {}) => {
  const files = new Map();

  const makeFileHandle = (name) => ({
    createWritable: async () => ({
      write: async (data) => {
        if (typeof data === 'string') {
          files.set(name, data);
          return;
        }
        files.set(name, Buffer.from(await data.arrayBuffer()));
      },
      close: async () => {}
    })
  });

  const directoryHandle = {
    name: 'Downloads',
    getFileHandle: async (name) => makeFileHandle(name),
    getDirectoryHandle: async (name, options) => {
      assert.equal(name, 'images');
      assert.equal(options.create, true);

      if (failImagesDirectory) {
        throw new Error('Could not create the images directory');
      }

      return {
        name,
        getFileHandle: async (filename) => makeFileHandle(`${name}/${filename}`)
      };
    }
  };

  return { directoryHandle, files };
};

const setupClientApp = async ({
  images = [
    { status: 'fulfilled', originalUrl: 'https://example.com/pic.png', filename: 'pic.png' }
  ],
  imageStatus = () => 200,
  historyStatus = 201
} = {}) => {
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

  const downloads = [];
  window.HTMLAnchorElement.prototype.click = function () {
    downloads.push({ download: this.download });
  };
  window.URL.createObjectURL = () => 'blob:mock-download';
  window.URL.revokeObjectURL = () => {};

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
        images
      });
    }

    if (url.startsWith('/api/conversions/conversion-1/images/')) {
      const filename = decodeURIComponent(url.split('/').pop());
      const status = imageStatus(filename);

      if (status !== 200) {
        return { ok: false, status };
      }

      return {
        ok: true,
        status: 200,
        blob: async () => new window.Blob([imageBytes], { type: 'image/png' })
      };
    }

    if (url === '/api/history' && options.method === 'POST') {
      return jsonResponse(
        { entry: { id: 'history-1' } },
        { ok: historyStatus < 400, status: historyStatus }
      );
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

  return { dom, window, document, requests, downloads, markdown, imageBytes };
};

test('client saves markdown and images into the picked folder', async () => {
  const { window, document, requests, dom, markdown, imageBytes } = await setupClientApp();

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

  dom.window.close();
});

test('client falls back to a browser download when the context is insecure', async () => {
  const { window, document, requests, downloads, dom } = await setupClientApp();

  Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
  let pickerCalls = 0;
  window.showDirectoryPicker = async () => {
    pickerCalls++;
    throw new Error('should not be called in an insecure context');
  };

  document.getElementById('editorSaveBtn').click();

  await waitFor(
    () => requests.some((request) => request.url === '/api/history' && request.options.method === 'POST'),
    'history POST'
  );

  assert.equal(pickerCalls, 0);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].download, 'My__Page.md');

  const historyBody = JSON.parse(
    requests.find((request) => request.url === '/api/history' && request.options.method === 'POST')
      .options.body
  );
  assert.equal(historyBody.savePath, 'Browser downloads');
  assert.equal(historyBody.imageCount, 0);

  dom.window.close();
});

test('client falls back to a browser download when the picker rejects with SecurityError', async () => {
  const { window, document, requests, downloads, dom } = await setupClientApp();

  window.showDirectoryPicker = async () => {
    throw { name: 'SecurityError', message: 'Folder access is blocked' };
  };

  document.getElementById('editorSaveBtn').click();

  await waitFor(() => downloads.length === 1, 'browser download');
  await waitFor(
    () => requests.some((request) => request.url === '/api/history' && request.options.method === 'POST'),
    'history POST'
  );

  const historyBody = JSON.parse(
    requests.find((request) => request.url === '/api/history' && request.options.method === 'POST')
      .options.body
  );
  assert.equal(historyBody.savePath, 'Browser downloads');

  dom.window.close();
});

test('client cancels silently when the folder picker is dismissed', async () => {
  const { window, document, requests, downloads, dom } = await setupClientApp();

  window.showDirectoryPicker = async () => {
    throw { name: 'AbortError' };
  };

  document.getElementById('editorSaveBtn').click();
  await new Promise((resolve) => setTimeout(resolve, 100));

  assert.equal(downloads.length, 0);
  assert.equal(
    requests.filter((request) => request.url === '/api/history' && request.options.method === 'POST').length,
    0
  );
  assert.equal(document.getElementById('toastContainer').textContent, '');

  dom.window.close();
});

test('client still records history when the images directory cannot be created', async () => {
  const { window, document, requests, dom } = await setupClientApp();

  const { directoryHandle, files } = createDirectoryHandle({ failImagesDirectory: true });
  window.showDirectoryPicker = async () => directoryHandle;

  document.getElementById('editorSaveBtn').click();

  await waitFor(
    () => requests.some((request) => request.url === '/api/history' && request.options.method === 'POST'),
    'history POST'
  );

  assert.equal(files.get('My__Page.md'), '# Converted article\n\nSaved from the browser.');

  const historyBody = JSON.parse(
    requests.find((request) => request.url === '/api/history' && request.options.method === 'POST')
      .options.body
  );
  assert.equal(historyBody.imageCount, 0);
  assert.match(document.getElementById('toastContainer').textContent, /Saved My__Page\.md/);

  dom.window.close();
});

test('client saves markdown and records only successful images when an image fails', async () => {
  const { window, document, requests, dom, imageBytes } = await setupClientApp({
    images: [
      { status: 'fulfilled', originalUrl: 'https://example.com/pic.png', filename: 'pic.png' },
      { status: 'fulfilled', originalUrl: 'https://example.com/bad.png', filename: 'bad.png' }
    ],
    imageStatus: (filename) => (filename === 'bad.png' ? 500 : 200)
  });

  const { directoryHandle, files } = createDirectoryHandle();
  window.showDirectoryPicker = async () => directoryHandle;

  document.getElementById('editorSaveBtn').click();

  await waitFor(
    () => requests.some((request) => request.url === '/api/history' && request.options.method === 'POST'),
    'history POST'
  );

  assert.deepEqual(files.get('images/pic.png'), imageBytes);
  assert.equal(files.has('images/bad.png'), false);

  const historyBody = JSON.parse(
    requests.find((request) => request.url === '/api/history' && request.options.method === 'POST')
      .options.body
  );
  assert.equal(historyBody.imageCount, 1);

  dom.window.close();
});

test('client warns when the history entry could not be recorded', async () => {
  const { window, document, requests, dom } = await setupClientApp({ historyStatus: 500 });

  const { directoryHandle, files } = createDirectoryHandle();
  window.showDirectoryPicker = async () => directoryHandle;

  document.getElementById('editorSaveBtn').click();

  await waitFor(
    () => requests.some((request) => request.url === '/api/history' && request.options.method === 'POST'),
    'history POST'
  );

  assert.equal(files.get('My__Page.md'), '# Converted article\n\nSaved from the browser.');
  assert.match(document.getElementById('toastContainer').textContent, /history/i);

  dom.window.close();
});
