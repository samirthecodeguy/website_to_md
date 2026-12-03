import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

test('sanitizeFilename produces a safe .md filename', async () => {
  const code = await fs.readFile(new URL('../public/save-utils.js', import.meta.url), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(code, context);

  const { sanitizeFilename } = context.Web2MDSaveUtils;

  assert.equal(sanitizeFilename('My Article: Part 1'), 'My_Article__Part_1.md');
  assert.equal(sanitizeFilename('report.md'), 'report.md');
  assert.equal(sanitizeFilename('foo/bar'), 'foo_bar.md');
  assert.equal(sanitizeFilename('..'), 'converted.md');
  assert.equal(sanitizeFilename(''), 'converted.md');
});
