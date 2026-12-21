/* GravityBot GitHub Pages Progressive Enhancement
   - Two-state color-scheme toggle (reverts to system when matching OS)
   - Install method tabs
   - Copy-to-clipboard with polite live-region announcement
   - Native <dialog> screenshot lightbox */

(() => {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const liveStatus = document.getElementById('live-status');

  function announce(message) {
    if (!liveStatus) return;
    liveStatus.textContent = '';
    requestAnimationFrame(() => {
      liveStatus.textContent = message;
    });
  }

  // 1. Two-state theme toggle (per Modern Web Guidance dark-mode-toggle)
  const themeBtn = document.getElementById('theme-toggle');
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function getStoredScheme() {
    try {
      const value = localStorage.getItem('color-scheme');
      return value === 'light' || value === 'dark' ? value : null;
    } catch {
      return null;
    }
  }

  function applyScheme(stored) {
    if (meta) {
      meta.content = stored || 'light dark';
    }
  }

  if (themeBtn && meta) {
    themeBtn.addEventListener('click', () => {
      const systemScheme = darkQuery.matches ? 'dark' : 'light';
      const currentRendered = getStoredScheme() || systemScheme;
      const target = currentRendered === 'dark' ? 'light' : 'dark';

      try {
        if (target === systemScheme) {
          localStorage.removeItem('color-scheme');
          applyScheme(null);
        } else {
          localStorage.setItem('color-scheme', target);
          applyScheme(target);
        }
      } catch {
        applyScheme(target === systemScheme ? null : target);
      }
      announce(`Switched to ${target} theme`);
    });

    window.addEventListener('storage', (event) => {
      if (event.key === 'color-scheme') {
        applyScheme(getStoredScheme());
      }
    });
  }

  // 2. Install tabs (accessible ARIA tabs)
  const tabButtons = Array.from(document.querySelectorAll('[role="tab"]'));
  const tabPanels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

  function activateTab(tab, focus = false) {
    const targetId = tab.getAttribute('aria-controls');
    for (const btn of tabButtons) {
      const selected = btn === tab;
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }
    for (const panel of tabPanels) {
      panel.hidden = panel.id !== targetId;
    }
    if (focus) tab.focus();
  }

  for (const btn of tabButtons) {
    btn.addEventListener('click', () => activateTab(btn));
    btn.addEventListener('keydown', (event) => {
      const idx = tabButtons.indexOf(btn);
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        activateTab(tabButtons[(idx + 1) % tabButtons.length], true);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        activateTab(tabButtons[(idx - 1 + tabButtons.length) % tabButtons.length], true);
      } else if (event.key === 'Home') {
        event.preventDefault();
        activateTab(tabButtons[0], true);
      } else if (event.key === 'End') {
        event.preventDefault();
        activateTab(tabButtons[tabButtons.length - 1], true);
      }
    });
  }

  // 3. Copy-to-clipboard buttons
  for (const btn of document.querySelectorAll('[data-copy-target]')) {
    btn.addEventListener('click', async () => {
      const targetId = btn.getAttribute('data-copy-target');
      const codeEl = targetId ? document.getElementById(targetId) : null;
      if (!codeEl) return;
      const text = codeEl.textContent?.trim() || '';
      try {
        await navigator.clipboard.writeText(text);
        const original = btn.textContent;
        btn.textContent = 'Copied';
        announce('Command copied to clipboard');
        window.setTimeout(() => {
          btn.textContent = original;
        }, 1800);
      } catch {
        announce('Unable to copy automatically; please select and copy the command');
      }
    });
  }

  // 4. Native <dialog> screenshot lightbox
  const lightbox = document.getElementById('screenshot-lightbox');
  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxCaption = document.getElementById('lightbox-caption');
  const lightboxClose = document.getElementById('lightbox-close');

  if (lightbox instanceof HTMLDialogElement && lightboxImg && lightboxCaption) {
    let lastTrigger = null;

    for (const trigger of document.querySelectorAll('.feature-shot-btn')) {
      trigger.addEventListener('click', () => {
        const img = trigger.querySelector('img');
        if (!img) return;
        lastTrigger = trigger;
        lightboxImg.src = img.currentSrc || img.src;
        lightboxImg.alt = img.alt;
        lightboxCaption.textContent = trigger.getAttribute('data-caption') || img.alt;
        lightbox.showModal();
      });
    }

    lightboxClose?.addEventListener('click', () => lightbox.close());

    // Backdrop click fallback for browsers without closedby="any"
    lightbox.addEventListener('click', (event) => {
      if (event.target === lightbox) {
        lightbox.close();
      }
    });

    lightbox.addEventListener('close', () => {
      if (lastTrigger instanceof HTMLElement) {
        lastTrigger.focus();
      }
    });
  }
})();
