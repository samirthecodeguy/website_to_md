# Client-side Save Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save Markdown and its images into a folder chosen by the user in the client computer's native folder picker.

**Architecture:** The server keeps image downloads in a temporary directory and exposes them through an opaque conversion id. The browser uses the File System Access API to select a folder and write the Markdown plus an `images/` subfolder, then records the save through a new history endpoint.

**Tech Stack:** Node.js, Express, vanilla browser JavaScript, File System Access API, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-03-client-side-save-design.md`

## Global Constraints

- Client-side folder selection only; the server must never write to the client's filesystem.
- `showDirectoryPicker` requires Chrome/Edge and HTTPS or `localhost`; unsupported contexts fall back to a browser download.
- Never send `tempPath` or any server filesystem path to the browser.
- Reject image filenames containing `/`, `\`, `..`, or path separators.

## Review Focus

- Unsupported browser or insecure context: Save must download the Markdown and explain why, not fail silently.
- Path traversal on the image endpoint: hostile filenames must return 400/404 without reading outside the temp directory.
- User cancels the native picker: no error toast and no history entry.
- An image fetch/write fails: Markdown still saves, and history records the successful image count.
- History location: show the selected folder name, never invent an absolute client path.

---

### Task 1: Safe child path helper

**Files:**
- Create: `lib/safe-path.js`
- Test: `test/safe-path.test.js`

**Interfaces:**
- Produces: `resolveChildPath(baseDir: string, filename: string): string | null`

- [ ] **Step 1: Write the failing test**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveChildPath } from '../lib/safe-path.js';

test('resolveChildPath accepts a plain filename', () => {
  assert.equal(resolveChildPath('/tmp/dir', 'image.png'), path.join('/tmp/dir', 'image.png'));
});

test('resolveChildPath rejects traversal and separators', () => {
  for (const name of ['../secret', '..\\secret', '..', '.', '', 'a/b.png']) {
    assert.equal(resolveChildPath('/tmp/dir', name), null);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/safe-path.test.js`
Expected: FAIL because `lib/safe-path.js` does not exist.

- [ ] **Step 3: Implement `resolveChildPath` in `lib/safe-path.js`**

Return `path.join(baseDir, filename)` only when `filename` is a non-empty string, is not `.` or `..`, and contains no `/` or `\`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/safe-path.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/safe-path.js test/safe-path.test.js
git commit -m "feat: add safe child path helper"
```

---

### Task 2: Server image streaming and history endpoint

**Files:**
- Modify: `server.js`
- Modify: `lib/history.js`
- Create: `test/server.test.js`

**Interfaces:**
- Produces: `registerConversion(tempDir: string): string`
- Produces: `GET /api/conversions/:id/images/:filename`
- Produces: `POST /api/history` accepting `{ url, title, savePath, filename, imageCount }`
- `/api/convert` additionally returns `conversionId` and images without `tempPath`.

- [ ] **Step 1: Write the failing test**

`test/server.test.js` starts the exported Express app on an ephemeral port, registers a conversion with a temp image, then asserts:

```js
const ok = await fetch(`${baseUrl}/api/conversions/${id}/images/pic.png`);
assert.equal(ok.status, 200);
assert.equal(ok.headers.get('content-type'), 'image/png');

const missing = await fetch(`${baseUrl}/api/conversions/${id}/images/nope.png`);
assert.equal(missing.status, 404);

const unknown = await fetch(`${baseUrl}/api/conversions/unknown/images/pic.png`);
assert.equal(unknown.status, 404);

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
```

Set `process.env.WEB2MD_HISTORY_DIR` to a temp directory before importing `../server.js` so the test does not touch the real history file.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/server.test.js`
Expected: FAIL because `registerConversion`, the image route, and `POST /api/history` do not exist.

- [ ] **Step 3: Implement server changes**

- Export `app` and `registerConversion`.
- Add `const conversionDirs = new Map()`.
- In `/api/convert`, call `registerConversion(tempDir)` when images exist, return `conversionId`, and strip `tempPath` from each image.
- Add the image route using `resolveChildPath`; return 404 for unknown ids and 400 for invalid filenames.
- Add `POST /api/history` using `history.addEntry`.
- Make `getStorageDir()` in `lib/history.js` honor `WEB2MD_HISTORY_DIR`.
- Only call `app.listen` when `server.js` is the main module; keep SIGINT/SIGTERM handlers inside that branch.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/server.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server.js lib/history.js test/server.test.js
git commit -m "feat: stream conversion images and record client saves"
```

---

### Task 3: Client native folder save flow

**Files:**
- Modify: `public/index.html`
- Modify: `public/app.js`
- Modify: `public/index.css`

**Interfaces:**
- Consumes: `conversionId` and images from `/api/convert`; `GET /api/conversions/:id/images/:filename`; `POST /api/history`.

- [ ] **Step 1: Update the editor header**

Add an editable filename input (`#saveFilenameInput`, class `save-filename-input`) next to `#editorSaveBtn`. Remove the `#dirPickerModal` markup and its modal/directory-picker CSS.

- [ ] **Step 2: Replace the old picker logic in `public/app.js`**

- Store `conversionId` in `currentConversionData`.
- Set `#saveFilenameInput` from the sanitized page title after conversion.
- On **Save Markdown**:
  - Derive a safe `.md` filename.
  - If `window.showDirectoryPicker` is unavailable, download the Markdown through a Blob link and record `savePath: 'Browser downloads'`.
  - Otherwise open `showDirectoryPicker({ id: 'web2md-save', mode: 'readwrite', startIn: 'downloads' })`.
  - Write the Markdown with `getFileHandle(...).createWritable()`.
  - Fetch each successful image from the image endpoint and write it under `images/` using `getDirectoryHandle('images', { create: true })`.
  - POST `{ url, title, savePath: dirHandle.name, filename, imageCount }` to `/api/history`.
  - Show a success toast and switch to `#history`.
  - Ignore `AbortError` when the user cancels; show an error toast for other failures.
- Remove the old directory-picker functions and event listeners (`openDirPicker`, `loadDirectory`, `renderDirPicker`, `confirmSaveBtn`, `driveSelect`).

- [ ] **Step 3: Manual verification**

Run `node server.js`, open the app in Chrome/Edge over `localhost` or HTTPS, convert a page with images, and click **Save Markdown**. Expected: the OS folder picker opens; the chosen folder contains `<filename>.md` and `images/`; History shows the folder name and image count.

- [ ] **Step 4: Commit**

```bash
git add public/index.html public/app.js public/index.css
git commit -m "feat: save markdown to a client-selected folder"
```

---

### Task 4: Final verification

- [ ] **Step 1: Run the full test suite**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 2: Check for leftover references**

Run: `grep -nE 'dirPicker|confirmSaveBtn|loadDirectory|tempPath' public server.js`
Expected: no UI references to the removed picker; `tempPath` only exists server-side.

- [ ] **Step 3: Verify the app boots**

Run: `PORT=3102 node server.js` then `curl -sS -o /dev/null -w '%{http_code}' http://localhost:3102/`
Expected: `200`.

- [ ] **Step 4: Commit any remaining changes**

```bash
git status --short
```
If clean, no commit is needed.
