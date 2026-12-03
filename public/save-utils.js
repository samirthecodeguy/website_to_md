(function (root) {
  /**
   * Turns a title or user-entered name into a safe Markdown filename.
   * @param {string} name
   * @returns {string}
   */
  function sanitizeFilename(name) {
    const base = String(name || '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '') || 'converted';

    return base.toLowerCase().endsWith('.md') ? base : `${base}.md`;
  }

  root.Web2MDSaveUtils = { sanitizeFilename };
})(typeof globalThis !== 'undefined' ? globalThis : this);
