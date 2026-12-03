# Preview-first editor with toggle and copy — Design

**Date:** 2026-12-03

## Intent

After a conversion, the editor view currently opens as a split pane: raw Markdown on the left, rendered preview on the right. Show the rendered Markdown first, full width, and let the user reveal the raw editor only when they want to edit. Add a Copy button that copies the final Markdown to the clipboard.

## Goals

- Open the editor view in preview-only mode after every conversion.
- Add a toggle button that shows/hides the raw editor pane; when open, keep the existing side-by-side split and drag resizer.
- Add a Copy button on the preview that copies the current edited Markdown source (`markdownEditor.value`).
- Give clear feedback: toggle state (`aria-pressed`), temporary "Copied" button state, and an existing-style toast.
- Keep the existing Save Markdown flow, history, theming, and mobile layout working.

## Non-goals

- Copying rendered HTML or rich text.
- Persisting the editor-open state across page reloads.
- Changing the Markdown conversion pipeline or Save behavior.

## Constraints

- Plain browser JavaScript, no new dependencies.
- Clipboard access may fail (insecure context, denied permission); fall back to a hidden textarea + `document.execCommand('copy')`, and show an error toast if both fail.
- Preserve dark/light theme tokens and accessibility rules from `.agents/AGENTS.md`.
- The resizer must not be draggable while the editor is hidden.

## Approach

- Add a `preview-only` class to `#splitPane` by default. CSS hides `.pane-left` and `.resizer`; `.pane-right` fills the container and loses its left border.
- Put the toggle and copy controls in the preview pane header, since that header is always visible.
- Toggling removes/adds `preview-only` and updates the button label (`Edit` / `Hide editor`) plus `aria-pressed`.
- Copy reads `markdownEditor.value`, writes it with `navigator.clipboard.writeText`, falls back to the textarea/`execCommand` path, then shows the existing toast.

## Parts decided

- Default state is preview-only, including after each new conversion, matching "first showing only the render".
- Toggle shows the raw editor next to the preview (not replacing it).
- Copy payload is the edited Markdown source, as chosen by the user.

## Verification

- New `node:test` + JSDOM test covers: preview-only on load after conversion, toggle reveals/hides the editor, copy writes the edited Markdown, and the existing save test still passes.
- Manually confirm in the browser: preview fills width, toggle opens the split, resizer works only when open, copy puts Markdown on the clipboard, toast appears, light/dark and mobile layouts still look right.
