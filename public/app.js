// Theme Manager
const { sanitizeFilename } = window.Web2MDSaveUtils;
const themeToggle = document.getElementById('themeToggle');

const getPreferredTheme = () => {
  const storedTheme = localStorage.getItem('theme');
  if (storedTheme) return storedTheme;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const setTheme = (theme) => {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('theme', theme);
};

// Initialize Theme
setTheme(getPreferredTheme());

themeToggle.addEventListener('click', () => {
  const currentTheme = document.documentElement.getAttribute('data-theme');
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  setTheme(newTheme);
});

// Navigation Views
const showView = (viewId) => {
  const views = ['converterView', 'editorView', 'historyView'];
  
  // Update nav link active state
  document.querySelectorAll('.nav-item').forEach(nav => {
    if (nav.getAttribute('href') === `#${viewId.replace('View', '')}`) {
      nav.classList.add('active');
    } else {
      nav.classList.remove('active');
    }
  });

  views.forEach(id => {
    const el = document.getElementById(id);
    if (id === viewId) {
      el.classList.add('active');
    } else {
      el.classList.remove('active');
    }
  });
};

// Hash Routing
const handleHashChange = () => {
  const hash = window.location.hash || '#convert';
  if (hash === '#history') {
    showView('historyView');
    loadHistory();
  } else if (hash === '#convert') {
    showView('converterView');
  }
};
window.addEventListener('hashchange', handleHashChange);
window.addEventListener('DOMContentLoaded', handleHashChange);

// Global state for current conversion
let currentConversionData = null;

// Convert Flow
const convertForm = document.getElementById('convertForm');
const urlInput = document.getElementById('urlInput');
const convertSubmitBtn = document.getElementById('convertSubmitBtn');
const errorMessage = document.getElementById('errorMessage');
const loadingState = document.getElementById('loadingState');

// Editor Pane references
const docTitle = document.getElementById('docTitle');
const docSource = document.getElementById('docSource');
const markdownEditor = document.getElementById('markdownEditor');
const markdownPreview = document.getElementById('markdownPreview');
const editorBackBtn = document.getElementById('editorBackBtn');
const editorSaveBtn = document.getElementById('editorSaveBtn');
const saveFilenameInput = document.getElementById('saveFilenameInput');

// Helper to escape HTML safely for textual output error messages
const escapeHtml = (text) => {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, m => map[m]);
};

const showError = (msg) => {
  errorMessage.textContent = escapeHtml(msg);
  errorMessage.style.display = 'block';
};

const hideError = () => {
  errorMessage.style.display = 'none';
  errorMessage.textContent = '';
};

// Debounce preview rendering
let debounceTimer;
const debounce = (callback, delay) => {
  return (...args) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => callback(...args), delay);
  };
};

const renderPreview = () => {
  const mdText = markdownEditor.value;
  if (typeof marked !== 'undefined' && typeof DOMPurify !== 'undefined') {
    const rawHtml = marked.parse(mdText);
    const cleanHtml = DOMPurify.sanitize(rawHtml);
    markdownPreview.innerHTML = cleanHtml;
  } else {
    // Fallback if CDN failed
    markdownPreview.textContent = mdText;
  }
};

markdownEditor.addEventListener('input', debounce(renderPreview, 150));

convertForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = urlInput.value.trim();
  if (!url) return;

  // Simple validation
  try {
    new URL(url);
  } catch (_) {
    showError('Please enter a valid absolute URL, including http:// or https://');
    return;
  }

  // Reset UI states
  hideError();
  convertSubmitBtn.disabled = true;
  convertSubmitBtn.classList.add('loading');
  loadingState.style.display = 'block';

  try {
    const response = await fetch('/api/convert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error?.message || 'Failed to convert website content.');
    }

    currentConversionData = {
      url: url,
      title: data.metadata?.title || 'Untitled Document',
      markdown: data.markdown,
      images: data.images || [],
      conversionId: data.conversionId || null
    };

    // Populate Editor view contents
    docTitle.textContent = currentConversionData.title;
    docSource.textContent = data.metadata?.source || url;
    markdownEditor.value = data.markdown;
    saveFilenameInput.value = sanitizeFilename(currentConversionData.title);
    
    // Render the initial preview pane contents
    renderPreview();
    setEditorOpen(false);
    
    // Switch views
    showView('editorView');
  } catch (err) {
    showError(err.message);
  } finally {
    convertSubmitBtn.disabled = false;
    convertSubmitBtn.classList.remove('loading');
    loadingState.style.display = 'none';
  }
});

// Editor Back Navigation
editorBackBtn.addEventListener('click', () => {
  if (confirm('Are you sure you want to go back? Unsaved changes in the editor will be lost.')) {
    showView('converterView');
    urlInput.value = '';
    hideError();
  }
});

// Phase 4 UI Logic: Toast, History, Save

// Toast Notification
const showToast = (message, type = 'success') => {
  const toastContainer = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  toastContainer.appendChild(toast);
  
  // Animate in
  requestAnimationFrame(() => toast.classList.add('show'));
  
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
};

// Save Markdown to a folder chosen on this computer
const recordHistory = async ({ url, title, savePath, filename, imageCount }) => {
  try {
    const res = await fetch('/api/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, title, savePath, filename, imageCount })
    });

    if (!res.ok) {
      console.warn(`Failed to record history: HTTP ${res.status}`);
      return false;
    }

    return true;
  } catch (err) {
    console.warn('Failed to record history:', err);
    return false;
  }
};

const downloadMarkdown = async (filename, markdown) => {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  if (currentConversionData) {
    const historyRecorded = await recordHistory({
      url: currentConversionData.url,
      title: currentConversionData.title,
      savePath: 'Browser downloads',
      filename,
      imageCount: 0
    });

    if (!historyRecorded) {
      showToast('Downloaded the Markdown, but could not record it in history.', 'error');
    }
  }
};

const saveMarkdownToClient = async () => {
  if (!currentConversionData) return;

  currentConversionData.markdown = markdownEditor.value;
  const filename = sanitizeFilename(saveFilenameInput.value || currentConversionData.title);
  saveFilenameInput.value = filename;

  const pickerAvailable =
    window.isSecureContext !== false && typeof window.showDirectoryPicker === 'function';

  if (!pickerAvailable) {
    showToast(
      'Native folder picker is unavailable here. Downloading only the Markdown; images are not saved in this fallback.',
      'error'
    );
    await downloadMarkdown(filename, currentConversionData.markdown);
    return;
  }

  let dirHandle;
  try {
    dirHandle = await window.showDirectoryPicker({
      id: 'web2md-save',
      mode: 'readwrite',
      startIn: 'downloads'
    });
  } catch (err) {
    if (err?.name === 'AbortError') return;

    if (!window.isSecureContext || err?.name === 'SecurityError' || err?.name === 'NotSupportedError') {
      showToast(
        'The native folder picker is unavailable here. Downloading only the Markdown; images are not saved in this fallback.',
        'error'
      );
      await downloadMarkdown(filename, currentConversionData.markdown);
      return;
    }

    showToast(err?.message || 'Could not open the folder picker.', 'error');
    return;
  }

  const saveBtnSpan = editorSaveBtn.querySelector('span');
  const originalLabel = saveBtnSpan?.textContent || 'Save Markdown';
  editorSaveBtn.disabled = true;
  if (saveBtnSpan) saveBtnSpan.textContent = 'Saving...';

  try {
    const mdHandle = await dirHandle.getFileHandle(filename, { create: true });
    const mdWritable = await mdHandle.createWritable();
    await mdWritable.write(currentConversionData.markdown);
    await mdWritable.close();

    const successfulImages = (currentConversionData.images || []).filter(
      (img) => img.status === 'fulfilled' && img.filename
    );
    let savedImageCount = 0;

    if (successfulImages.length > 0 && currentConversionData.conversionId) {
      try {
        const imagesDir = await dirHandle.getDirectoryHandle('images', { create: true });

        for (const img of successfulImages) {
          try {
            const imageRes = await fetch(
              `/api/conversions/${encodeURIComponent(currentConversionData.conversionId)}/images/${encodeURIComponent(img.filename)}`
            );
            if (!imageRes.ok) throw new Error(`HTTP ${imageRes.status}`);

            const blob = await imageRes.blob();
            const imageHandle = await imagesDir.getFileHandle(img.filename, { create: true });
            const imageWritable = await imageHandle.createWritable();
            await imageWritable.write(blob);
            await imageWritable.close();
            savedImageCount++;
          } catch (err) {
            console.warn(`Failed to save image ${img.filename}:`, err);
          }
        }
      } catch (err) {
        console.warn('Failed to save conversion images:', err);
      }
    }

    const historyRecorded = await recordHistory({
      url: currentConversionData.url,
      title: currentConversionData.title,
      savePath: dirHandle.name,
      filename,
      imageCount: savedImageCount
    });

    showToast(
      `Saved ${filename}${savedImageCount ? ` with ${savedImageCount} image(s)` : ''} to "${dirHandle.name}".`,
      'success'
    );

    if (!historyRecorded) {
      showToast('Saved the file, but could not record it in history.', 'error');
    }

    window.location.hash = '#history';
  } catch (err) {
    showToast(err?.message || 'Failed to save Markdown.', 'error');
  } finally {
    editorSaveBtn.disabled = false;
    if (saveBtnSpan) saveBtnSpan.textContent = originalLabel;
  }
};

editorSaveBtn.addEventListener('click', saveMarkdownToClient);

// History Logic
const loadHistory = async () => {
  const historyGrid = document.getElementById('historyGrid');
  if (!historyGrid) return;
  historyGrid.innerHTML = '<div class="loading-text">Loading history...</div>';
  
  try {
    const res = await fetch('/api/history');
    const entries = await res.json();
    
    if (entries.length === 0) {
      historyGrid.innerHTML = '<div class="empty-state">No conversion history yet.</div>';
      return;
    }
    
    historyGrid.innerHTML = entries.map(entry => {
      const status = escapeHtml(String(entry.status || 'unknown'));

      return `
      <div class="history-card glass-card">
        <div class="card-header">
          <span class="status-badge status-${status}">${status}</span>
          <button class="icon-btn delete-btn" data-id="${entry.id}" aria-label="Delete entry">🗑️</button>
        </div>
        <h3 class="card-title">${escapeHtml(entry.title)}</h3>
        <a href="${escapeHtml(entry.url || '')}" target="_blank" class="card-url">${escapeHtml(entry.url || '')}</a>
        <div class="card-meta">
          <span>📅 ${new Date(entry.date).toLocaleDateString()}</span>
          <span>🖼️ ${entry.imageCount} images</span>
        </div>
        <div class="card-path">💾 ${escapeHtml(entry.savePath + '/' + entry.filename)}</div>
      </div>
    `;
    }).join('');
    
    // Add delete listeners
    document.querySelectorAll('.delete-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = e.currentTarget.dataset.id;
        if (confirm('Delete this history entry?')) {
          await deleteHistory(id);
          loadHistory(); // Reload
        }
      });
    });
  } catch (err) {
    historyGrid.innerHTML = `<div class="error-text">Failed to load history: ${err.message}</div>`;
  }
};

const deleteHistory = async (id) => {
  try {
    const res = await fetch(`/api/history/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Failed to delete');
    showToast('Entry deleted');
  } catch (err) {
    showToast(err.message, 'error');
  }
};

// Draggable Split Pane Resizer
const resizer = document.getElementById('paneResizer');
const leftPane = document.getElementById('leftPane');
const rightPane = document.getElementById('rightPane');
const splitPane = document.getElementById('splitPane');
const editorToggleBtn = document.getElementById('editorToggleBtn');

const setEditorOpen = (open) => {
  splitPane.classList.toggle('preview-only', !open);
  editorToggleBtn.setAttribute('aria-pressed', String(open));
  editorToggleBtn.textContent = open ? 'Hide editor' : 'Edit';
  editorToggleBtn.setAttribute(
    'aria-label',
    open ? 'Hide Markdown editor' : 'Show Markdown editor'
  );
};

editorToggleBtn.addEventListener('click', () => {
  setEditorOpen(splitPane.classList.contains('preview-only'));
});

const copyMarkdownBtn = document.getElementById('copyMarkdownBtn');
const COPY_FEEDBACK_MS = 1500;
let copyFeedbackTimer;

const copyText = async (text) => {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (err) {
      console.warn('Clipboard API failed, trying fallback:', err);
    }
  }

  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', '');
  helper.style.position = 'fixed';
  helper.style.top = '-9999px';
  document.body.appendChild(helper);
  helper.select();
  const copied = document.execCommand('copy');
  helper.remove();

  if (!copied) throw new Error('Could not access the clipboard.');
};

const copyMarkdown = async () => {
  try {
    await copyText(markdownEditor.value);
    copyMarkdownBtn.textContent = 'Copied';
    clearTimeout(copyFeedbackTimer);
    copyFeedbackTimer = setTimeout(() => {
      copyMarkdownBtn.textContent = 'Copy';
    }, COPY_FEEDBACK_MS);
    showToast('Markdown copied to clipboard.');
  } catch (err) {
    showToast(err.message || 'Could not copy Markdown.', 'error');
  }
};

copyMarkdownBtn.addEventListener('click', copyMarkdown);

let isDragging = false;

const startResize = () => {
  isDragging = true;
  resizer.classList.add('dragging');
  document.body.style.cursor = 'col-resize';
};

const stopResize = () => {
  if (isDragging) {
    isDragging = false;
    resizer.classList.remove('dragging');
    document.body.style.cursor = '';
  }
};

const resize = (clientX) => {
  if (!isDragging) return;
  const splitPaneRect = splitPane.getBoundingClientRect();
  const percentage = ((clientX - splitPaneRect.left) / splitPaneRect.width) * 100;
  if (percentage > 15 && percentage < 85) {
    leftPane.style.width = `${percentage}%`;
  }
};

// Mouse listeners
resizer.addEventListener('mousedown', startResize);
document.addEventListener('mousemove', (e) => resize(e.clientX));
document.addEventListener('mouseup', stopResize);

// Touch listeners (mobile/tablet fallback)
resizer.addEventListener('touchstart', startResize);
document.addEventListener('touchmove', (e) => {
  if (e.touches.length > 0) {
    resize(e.touches[0].clientX);
  }
});
document.addEventListener('touchend', stopResize);
