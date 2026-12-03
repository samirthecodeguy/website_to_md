# Client-side Save via File System Access API — Design

**Date:** 2026-12-03

## Intent

Clicking **Save Markdown** must open the native folder picker on the computer viewing the web app, not on the server. The user picks a folder; the browser writes the Markdown and downloaded images there.

## Goals

- Open the client OS folder picker with `window.showDirectoryPicker()`.
- Write `<filename>.md` and `images/` into the selected folder.
- Keep the existing `./images/<file>` links working.
- Record the save in history without exposing server paths.
- Fall back to a normal browser download when the API is unavailable.

## Non-goals

- Firefox/Safari native folder picker support.
- Writing client files from the server.
- Showing the client's absolute folder path in history (browsers do not expose it).

## Constraints

- File System Access API requires a Chromium browser and a secure context (HTTPS or `localhost`).
- The server must not send `tempPath` values to the browser.
- Image bytes must be served through an opaque conversion id, with path traversal blocked.

## Approach

- `/api/convert` returns a `conversionId` mapped server-side to the temporary image directory.
- Images are fetched with `GET /api/conversions/:id/images/:filename`.
- The client calls `showDirectoryPicker({ mode: 'readwrite' })`, writes the Markdown and images, then calls `POST /api/history`.
- The old in-app directory picker modal is removed; the filename is editable in the editor header.
