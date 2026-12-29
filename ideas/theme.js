(() => {
  'use strict';
  const KEY = 'ideas-libro:tema:v1';
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  let preference = 'auto';

  function load() {
    try {
      const saved = localStorage.getItem(KEY);
      preference = ['auto','light','dark'].includes(saved) ? saved : 'auto';
    } catch (_) { preference = 'auto'; }
  }

  function apply() {
    const dark = preference === 'dark' || (preference === 'auto' && media.matches);
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.themePreference = preference;
    // Use a single override tag to take precedence over media-specific tags.
    let override = document.getElementById('theme-color-override');
    if (preference === 'auto') {
      if (override) override.remove();
    } else {
      if (!override) {
        override = document.createElement('meta');
        override.id = 'theme-color-override';
        override.name = 'theme-color';
        document.head.insertBefore(override, document.head.firstChild);
      }
      override.content = dark ? '#121212' : '#FFFFFF';
    }
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === preference));
    });
    const toggle = document.getElementById('theme-toggle');
    if (toggle) {
      const label = preference === 'auto' ? 'Automático' : preference === 'dark' ? 'Oscuro' : 'Claro';
      toggle.setAttribute('aria-label', 'Apariencia: ' + label);
      toggle.title = 'Apariencia: ' + label;
    }
  }

  load();
  apply();

  document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.getElementById('theme-toggle');
    const menu = document.getElementById('theme-menu');
    function close(restoreFocus = false) {
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      if (restoreFocus) toggle.focus();
    }
    toggle.addEventListener('click', () => {
      menu.hidden = !menu.hidden;
      toggle.setAttribute('aria-expanded', String(!menu.hidden));
    });
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
      button.addEventListener('click', () => {
        preference = button.dataset.themeChoice;
        try { localStorage.setItem(KEY, preference); } catch (_) {}
        apply();
        if (menu.contains(button)) close(true);
      });
    });
    document.addEventListener('click', event => {
      if (!menu.hidden && !event.target.closest('.theme-control')) close();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !menu.hidden) close(true);
    });
    window.addEventListener('popstate', close.bind(null, false));
    apply();
  });

  media.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.key === KEY || event.key === null) { load(); apply(); }
  });
})();
