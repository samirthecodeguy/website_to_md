import path from 'node:path';

/**
 * Resolves a filename inside a base directory, rejecting anything that could
 * escape it or address a nested path.
 * @param {string} baseDir
 * @param {string} filename
 * @returns {string|null}
 */
export function resolveChildPath(baseDir, filename) {
  if (typeof filename !== 'string' || !filename) return null;
  if (filename === '.' || filename === '..') return null;
  if (filename.includes('/') || filename.includes('\\')) return null;
  if (path.basename(filename) !== filename) return null;

  return path.join(baseDir, filename);
}
