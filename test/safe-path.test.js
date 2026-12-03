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
