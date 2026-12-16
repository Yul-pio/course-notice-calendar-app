(() => {
  'use strict';

  function fallbackCopy(value) {
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.left = '-9999px';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    if (!copied) throw new Error('copy failed');
  }

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-copy-qq], [data-copy-text]');
    if (!button) return;
    const originalLabel = button.dataset.originalLabel || button.textContent.trim();
    button.dataset.originalLabel = originalLabel;
    const value = button.dataset.copyQq || button.dataset.copyText || '';
    if (!value) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else fallbackCopy(value);
      button.textContent = '已复制 ✓';
      button.classList.add('is-copied');
    } catch {
      try {
        fallbackCopy(value);
        button.textContent = '已复制 ✓';
        button.classList.add('is-copied');
      } catch {
        button.textContent = '请手动复制';
      }
    }
    window.setTimeout(() => {
      button.textContent = originalLabel;
      button.classList.remove('is-copied');
    }, 2200);
  });
})();