import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const historyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'web2md-history-'));
const imageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'web2md-images-'));
process.env.WEB2MD_HISTORY_DIR = historyDir;

const { app, registerConversion } = await import('../server.js');

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(historyDir, { recursive: true, force: true });
  await fs.rm(imageDir, { recursive: true, force: true });
});

test('serves registered conversion images and rejects missing images or ids', async () => {
  const imagePath = path.join(imageDir, 'pic.png');
  const imageBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  await fs.writeFile(imagePath, imageBytes);

  const id = registerConversion(imageDir);

  const ok = await fetch(`${baseUrl}/api/conversions/${id}/images/pic.png`);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), imageBytes);

  const missing = await fetch(`${baseUrl}/api/conversions/${id}/images/nope.png`);
  assert.equal(missing.status, 404);

  const unknown = await fetch(`${baseUrl}/api/conversions/unknown/images/pic.png`);
  assert.equal(unknown.status, 404);
});

test('rejects encoded traversal attempts on the image endpoint', async () => {
  const id = registerConversion(imageDir);
  const secretDir = path.dirname(imageDir);
  await fs.writeFile(path.join(secretDir, 'web2md-secret.txt'), 'secret');

  for (const filename of ['%2e%2e%2fweb2md-secret.txt', '..%2Fweb2md-secret.txt', '..%5Cweb2md-secret.txt']) {
    const response = await fetch(`${baseUrl}/api/conversions/${id}/images/${filename}`);
    assert.ok([400, 404].includes(response.status), `${filename} returned ${response.status}`);
  }
});

test('removes the legacy server-side filesystem endpoints', async () => {
  const save = await fetch(`${baseUrl}/api/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      markdown: '# x',
      images: [],
      savePath: path.join(historyDir, 'does-not-exist'),
      filename: 'x.md'
    })
  });
  assert.equal(save.status, 404);

  const browse = await fetch(`${baseUrl}/api/browse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ getDrives: true })
  });
  assert.equal(browse.status, 404);
});

test('rejects non-http history urls and path-like save folders', async () => {
  const badUrl = await fetch(`${baseUrl}/api/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'javascript:alert(1)',
      title: 'Bad',
      savePath: 'Downloads',
      filename: 'bad.md',
      imageCount: 0
    })
  });
  assert.equal(badUrl.status, 400);

  const badSavePath = await fetch(`${baseUrl}/api/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'https://example.com/article',
      title: 'Bad',
      savePath: '../escape',
      filename: 'bad.md',
      imageCount: 0
    })
  });
  assert.equal(badSavePath.status, 400);

  const absoluteSavePath = await fetch(`${baseUrl}/api/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'https://example.com/article',
      title: 'Bad',
      savePath: '/etc',
      filename: 'bad.md',
      imageCount: 0
    })
  });
  assert.equal(absoluteSavePath.status, 400);
});

test('records and lists a client-side save in history', async () => {
  const saved = await fetch(`${baseUrl}/api/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'https://example.com/article',
      title: 'Example',
      savePath: 'Downloads',
      filename: 'example.md',
      imageCount: 2
    })
  });

  assert.equal(saved.status, 201);
  const { entry } = await saved.json();
  assert.equal(entry.filename, 'example.md');

  const list = await fetch(`${baseUrl}/api/history`);
  assert.equal(list.status, 200);
  const entries = await list.json();
  assert.equal(entries[0].filename, 'example.md');
  assert.equal(entries[0].imageCount, 2);
});
