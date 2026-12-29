(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const PREFIX = 'ideas-libro:idea:';
  const CONFIG_KEY = 'ideas-libro:config:v1';
  const DRAFT_KEY = 'ideas-libro:draft:v1';

  const idea = $('idea');
  let syncing = null;
  let rerun = false;
  let syncError = '';
  const REJECT_KEY = 'ideas-libro:rechazo:v1';
  const MAX_TEXT = 5000;
  let halted = false;
  try {
    const savedError = localStorage.getItem(REJECT_KEY);
    if (savedError) { halted = true; syncError = savedError; }
  } catch (_) {}

  function clearError() {
    halted = false;
    syncError = '';
    try { localStorage.removeItem(REJECT_KEY); } catch (_) {}
  }

  function rejectionMessage(code) {
    const messages = {
      unauthorized: 'La clave no es correcta. Revísala en Ajustes.',
      text_too_long: 'El servidor rechazó una idea porque supera los 5000 caracteres.',
      body_too_large: 'El servidor rechazó una idea porque es demasiado grande.',
      invalid_text: 'El servidor no aceptó el texto de una idea.',
      invalid_json: 'El servidor no pudo leer la idea enviada.',
      invalid_id: 'El servidor no aceptó el identificador de una idea.',
      invalid_origen: 'El servidor no aceptó el origen de una idea.',
      invalid_date: 'El servidor no aceptó la fecha de una idea.',
      not_configured: 'Falta configurar el servidor que recibe tus ideas.',
      missing_sheet: 'No se encontró la hoja donde se guardan tus ideas.',
      bad_headers: 'La hoja de ideas necesita una revisión en su configuración.',
      busy: 'El servidor está ocupado. Inténtalo de nuevo en un momento.',
      server_error: 'El servidor tuvo un problema. Inténtalo de nuevo más tarde.'
    };
    const message = Object.prototype.hasOwnProperty.call(messages, code)
      ? messages[code] : 'El servidor no aceptó el envío.';
    return message + ' Los envíos se detuvieron; tus ideas siguen guardadas en el teléfono.';
  }
  let settingsChanged = false;
  let onlineRetry = false;
  let recognition = null;
  let listening = false;
  let interim = '';
  let feedbackTimer = null;

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  function uuid() {
    if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const h = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return h.slice(0,8) + '-' + h.slice(8,12) + '-' + h.slice(12,16) + '-' + h.slice(16,20) + '-' + h.slice(20);
  }

  function fechaChihuahua(date = new Date()) {
    const parts = {};
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Chihuahua',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23'
    });
    for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
    const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    const offset = Math.round((asUTC - Math.floor(date.getTime() / 1000) * 1000) / 60000);
    const abs = Math.abs(offset);
    const pad = n => String(n).padStart(2, '0');
    return parts.year + '-' + parts.month + '-' + parts.day + 'T' +
      parts.hour + ':' + parts.minute + ':' + parts.second +
      (offset < 0 ? '-' : '+') + pad(Math.floor(abs / 60)) + ':' + pad(abs % 60);
  }

  function validEndpoint(value) {
    try {
      const u = new URL(value);
      if (u.username || u.password || u.hash) return false;
      if (u.protocol === 'https:') return true;
      return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    } catch (_) { return false; }
  }

  function getConfig() {
    try {
      const c = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
      if (c && typeof c.endpoint === 'string' && validEndpoint(c.endpoint) &&
          typeof c.token === 'string' && c.token) return c;
    } catch (_) {}
    return null;
  }

  function readIdeas() {
    const list = [];
    let damaged = false;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(PREFIX)) continue;
        try {
          const item = JSON.parse(localStorage.getItem(key));
          if (item && item.id && typeof item.texto === 'string') list.push(item);
          else damaged = true;
        } catch (_) { damaged = true; }
      }
    } catch (_) { damaged = true; }
    list.sort((a, b) => (Date.parse(b.fecha) - Date.parse(a.fecha)) || ((b.orden || 0) - (a.orden || 0)));
    return { list, damaged };
  }

  function writeIdea(item) {
    localStorage.setItem(PREFIX + item.id, JSON.stringify(item));
  }

  function formatDate(value) {
    try {
      return new Intl.DateTimeFormat('es-MX', {
        timeZone: 'America/Chihuahua',
        day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
      }).format(new Date(value)) + ' · hora de Chihuahua';
    } catch (_) { return value; }
  }

  function render() {
    const { list, damaged } = readIdeas();
    const config = getConfig();
    const pending = list.filter(x => x.estado !== 'enviada').length;
    const ul = $('ideas');
    ul.replaceChildren();

    for (const item of list.slice(0, 5)) {
      const li = document.createElement('li');
      li.dataset.id = item.id;
      const body = document.createElement('div');
      body.className = 'idea-body';
      const text = document.createElement('p');
      text.className = 'idea-text';
      text.textContent = item.texto;
      const time = document.createElement('time');
      time.className = 'idea-date';
      time.dateTime = item.fecha;
      time.textContent = formatDate(item.fecha);
      const status = document.createElement('span');
      const state = item.estado === 'enviada' ? 'enviada' : 'pendiente';
      status.className = 'status ' + state;
      status.textContent = state;
      body.append(text, time, status);
      li.append(body);
      ul.append(li);
    }
    $('empty').hidden = list.length > 0;

    let message = '';
    if (!config) {
      message = 'Falta conectar — tus ideas están guardadas en el teléfono';
    } else if (pending && !navigator.onLine && !halted) {
      message = 'Sin conexión — tus ideas están guardadas en el teléfono y se enviarán al volver la señal.';
    } else if (pending && syncError) {
      message = syncError;
    }
    if (damaged) message = 'No se pudo leer parte del almacenamiento del teléfono. No borres los datos de esta app.';
    $('banner').hidden = !message;
    $('banner-text').textContent = message;
    $('banner-action').hidden = !!config;
    $('retry').hidden = !(config && pending);
    $('retry').disabled = !!syncing;
    $('retry').textContent = syncing ? 'Enviando…' : 'Reintentar envío';
  }

  function feedback(text, error = false) {
    clearTimeout(feedbackTimer);
    const el = $('feedback');
    el.textContent = text;
    el.classList.toggle('error', error);
    if (!error && text) feedbackTimer = setTimeout(() => { el.textContent = ''; }, 4000);
  }

  async function sendPending() {
    while (true) {
      const config = getConfig();
      if (!config || !navigator.onLine || halted) return;
      const pending = readIdeas().list.filter(x => x.estado !== 'enviada').reverse();
      if (!pending.length) { syncError = ''; return; }

      let failed = false;
      for (const item of pending) {
        const current = getConfig();
        if (!current || current.endpoint !== config.endpoint || current.token !== config.token) {
          rerun = true;
          return;
        }
        // Another tab may already have sent it.
        let latest;
        try { latest = JSON.parse(localStorage.getItem(PREFIX + item.id)); }
        catch (_) { return; }
        if (!latest || latest.estado === 'enviada') continue;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        try {
          const response = await fetch(config.endpoint, {
            method: 'POST',
            mode: 'cors',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              token: config.token,
              id: latest.id,
              fecha: latest.fecha,
              texto: latest.texto,
              origen: 'app'
            }),
            redirect: 'follow',
            credentials: 'omit',
            cache: 'no-store',
            referrerPolicy: 'no-referrer',
            signal: controller.signal
          });
          let data = null;
          try { data = await response.json(); } catch (_) {}
          if (!response.ok || !data || data.ok !== true ||
              (data.status !== 'created' && data.status !== 'duplicate')) {
            const err = new Error('Respuesta no válida');
            err.rejected = true;
            err.serverRejected = !!data && data.ok === false;
            err.code = data && typeof data.error === 'string' ? data.error : '';
            throw err;
          }
          writeIdea({ ...latest, estado: 'enviada' });
          clearError();
        } catch (err) {
          failed = true;
          if (err && err.serverRejected) {
            halted = true;
            syncError = rejectionMessage(err.code);
            try { localStorage.setItem(REJECT_KEY, syncError); } catch (_) {}
          } else syncError = err && err.rejected
            ? 'El servidor no confirmó el envío. Revisa la conexión en Ajustes; tus ideas siguen guardadas en el teléfono.'
            : 'No se pudo enviar por ahora. Tus ideas siguen guardadas en el teléfono y se volverán a enviar.';
        } finally {
          clearTimeout(timer);
          render();
        }
        if (failed) break;
      }
      if (failed) {
        const current = getConfig();
        if (rerun && current && (current.endpoint !== config.endpoint || current.token !== config.token)) {
          clearError();
          rerun = false;
          continue;
        }
        return;
      }
      return;
    }
  }

  function sync(reason = 'retry') {
    if (halted) {
      // Save additional ideas locally without retrying a rejected queue.
      if (reason === 'save' || reason === 'visible') return Promise.resolve();
      if (syncing || !navigator.onLine) return Promise.resolve();
      clearError();
    }
    if (syncing) { rerun = true; return syncing; }
    syncing = (async () => {
      // Defer one microtask so syncing is assigned before rendering.
      await Promise.resolve();
      try {
        do {
          rerun = false;
          if (navigator.locks && navigator.locks.request) {
            await navigator.locks.request('ideas-libro-sync', sendPending);
          } else {
            await sendPending();
          }
          if (rerun && (halted || (syncError && !(getConfig() && (settingsChanged || onlineRetry))))) rerun = false;
          settingsChanged = false;
          onlineRetry = false;
        } while (rerun);
      } catch (_) {
        syncError = 'No se pudo enviar por ahora. Tus ideas siguen guardadas en el teléfono y se volverán a enviar.';
      } finally {
        syncing = null;
        render();
      }
    })();
    render();
    return syncing;
  }

  function appendText(base, addition) {
    addition = (addition || '').trim();
    if (!addition) return base;
    if (!base) return addition;
    return base + (/\s$/.test(base) ? '' : ' ') + addition;
  }

  function updateCounter() {
    const count = appendText(idea.value, interim).trim().length;
    const el = $('char-count');
    el.hidden = count < 4000;
    const exceeded = count > MAX_TEXT;
    el.classList.toggle('exceeded', exceeded);
    idea.setAttribute('aria-invalid', String(exceeded));
    const fmt = n => n.toLocaleString('es-MX');
    el.textContent = exceeded
      ? fmt(count) + ' / 5,000 caracteres. Acorta o divide tu idea para guardarla; el texto se conserva aquí.'
      : fmt(count) + ' / 5,000 caracteres' + (count === MAX_TEXT ? '. Llegaste al límite.' : '. Te quedan ' + fmt(MAX_TEXT - count) + '.');
  }

  function storeDraft() {
    updateCounter();
    try {
      const draft = appendText(idea.value, interim);
      if (draft) localStorage.setItem(DRAFT_KEY, draft);
      else localStorage.removeItem(DRAFT_KEY);
      $('draft-status').textContent = draft ? 'Borrador guardado' : 'Se guarda en tu teléfono';
    } catch (_) {
      $('draft-status').textContent = 'Toca Guardar para conservar tu idea';
    }
  }

  function setListening(on) {
    listening = on;
    $('mic').classList.toggle('recording', on);
    $('mic').setAttribute('aria-pressed', String(on));
    $('mic-label').textContent = on ? 'Detener' : 'Dictar';
  }

  function speechHint(text) {
    $('speech-hint').textContent = text;
    $('speech-hint').hidden = !text;
  }

  function commitInterim() {
    if (interim) {
      idea.value = appendText(idea.value, interim);
      interim = '';
    }
    $('interim').hidden = true;
    $('interim').textContent = '';
  }

  function detachRecognition() {
    const r = recognition;
    recognition = null;
    if (r) {
      r.onresult = r.onerror = r.onend = null;
      try { r.abort(); } catch (_) {}
    }
    commitInterim();
    setListening(false);
  }

  function startDictation() {
    if (!SpeechRecognition) return;
    detachRecognition();
    let r;
    try { r = new SpeechRecognition(); }
    catch (_) {
      speechHint('No se pudo iniciar el dictado: usa el micrófono del teclado.');
      return;
    }
    r.lang = 'es-MX';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    recognition = r;
    const processed = new Set();
    let fatal = false;

    r.stopRequested = () => {
      try { r.stop(); } catch (_) { detachRecognition(); storeDraft(); }
    };

    r.onresult = (event) => {
      if (recognition !== r) return;
      let currentInterim = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0] ? result[0].transcript : '';
        if (result.isFinal) {
          if (!processed.has(i)) {
            processed.add(i);
            idea.value = appendText(idea.value, transcript);
          }
        } else {
          currentInterim = appendText(currentInterim, transcript);
        }
      }
      interim = currentInterim;
      $('interim').textContent = interim ? 'Escuchando: ' + interim : '';
      $('interim').hidden = !interim;
      storeDraft();
    };

    r.onerror = (event) => {
      if (recognition !== r) return;
      if (event.error === 'no-speech') return;
      fatal = true;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        speechHint('No hay permiso para usar el micrófono. Permítelo en Chrome o usa el micrófono del teclado.');
      } else if (event.error !== 'aborted') {
        speechHint('Se interrumpió el dictado. Tu texto se conserva; usa el micrófono del teclado o vuelve a intentarlo.');
      }
    };

    r.onend = () => {
      if (recognition !== r) return;
      commitInterim();
      storeDraft();
      recognition = null;
      setListening(false);
      if (!fatal) speechHint('');
      idea.scrollTop = idea.scrollHeight;
    };

    try {
      idea.blur();
      speechHint('Te escucho. Habla y toca Detener cuando termines.');
      setListening(true);
      r.start();
    } catch (_) {
      detachRecognition();
      speechHint('No se pudo iniciar el dictado: usa el micrófono del teclado.');
    }
  }

  if (SpeechRecognition) {
    $('mic').hidden = false;
    $('mic').addEventListener('click', () => {
      if (recognition) {
        if (listening) {
          setListening(false);
          recognition.stopRequested();
        } else {
          detachRecognition();
          storeDraft();
          startDictation();
        }
      } else startDictation();
    });
    idea.addEventListener('focus', () => {
      // If the user chooses to edit manually, preserve anything dictated so far.
      if (recognition) {
        detachRecognition();
        speechHint('');
        storeDraft();
      }
    });
  } else {
    $('mic').hidden = true;
    speechHint('El dictado no está disponible aquí: usa el micrófono del teclado.');
  }

  idea.addEventListener('input', storeDraft);

  $('idea-form').addEventListener('submit', (event) => {
    event.preventDefault();
    detachRecognition();
    if (SpeechRecognition) speechHint('');
    const texto = idea.value.trim();
    if (!texto) {
      feedback('Escribe o dicta una idea primero.', true);
      idea.focus();
      return;
    }
    if (texto.length > 5000) {
      feedback('No se guardó la idea: supera los 5,000 caracteres. Tu borrador sigue aquí.', true);
      idea.focus();
      return;
    }
    const now = new Date();
    const existing = readIdeas().list;
    const orden = existing.reduce((max, x) => Math.max(max, x.orden || 0), 0) + 1;
    const item = {
      id: uuid(),
      fecha: fechaChihuahua(now),
      texto,
      origen: 'app',
      estado: 'pendiente',
      orden
    };
    try {
      writeIdea(item);
    } catch (_) {
      storeDraft();
      feedback('No se pudo guardar en el teléfono. Tu texto sigue aquí; no cierres la app.', true);
      return;
    }
    idea.value = '';
    try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
    $('draft-status').textContent = 'Se guarda en tu teléfono';
    updateCounter();
    feedback('Idea guardada.');
    render();
    idea.focus({ preventScroll: true });
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }
    sync('save');
  });

  idea.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      $('idea-form').requestSubmit();
    }
  });

  function hideToken() {
    $('token').type = 'password';
    $('toggle-token').textContent = 'Mostrar';
    $('toggle-token').setAttribute('aria-pressed', 'false');
  }

  function showSettings() {
    if (recognition) {
      detachRecognition();
      speechHint('');
      storeDraft();
    }
    const c = getConfig();
    $('endpoint').value = c ? c.endpoint : '';
    $('token').value = c ? c.token : '';
    $('settings-error').hidden = true;
    hideToken();
    $('main-view').hidden = true;
    $('settings-view').hidden = false;
    $('settings-open').hidden = true;
    $('back').hidden = false;
    $('header-title').textContent = 'Ajustes';
    window.scrollTo(0, 0);
  }

  function showMain(focus = true) {
    hideToken();
    $('token').value = '';
    $('settings-view').hidden = true;
    $('main-view').hidden = false;
    $('settings-open').hidden = false;
    $('back').hidden = true;
    $('header-title').textContent = 'Ideas del libro';
    render();
    window.scrollTo(0, 0);
    if (focus) idea.focus({ preventScroll: true });
  }

  function openSettings() {
    if (!$('settings-view').hidden) return;
    history.pushState({ ideasLibro: 'ajustes' }, '');
    showSettings();
  }

  function closeSettings() {
    if (history.state && history.state.ideasLibro === 'ajustes') history.back();
    else showMain();
  }

  window.addEventListener('popstate', (event) => {
    if (event.state && event.state.ideasLibro === 'ajustes') showSettings();
    else showMain();
  });
  $('settings-open').addEventListener('click', openSettings);
  $('banner-action').addEventListener('click', openSettings);
  $('back').addEventListener('click', closeSettings);
  $('toggle-token').addEventListener('click', () => {
    const showing = $('token').type === 'password';
    $('token').type = showing ? 'text' : 'password';
    $('toggle-token').textContent = showing ? 'Ocultar' : 'Mostrar';
    $('toggle-token').setAttribute('aria-pressed', String(showing));
  });

  $('settings-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const endpoint = $('endpoint').value.trim();
    const token = $('token').value.trim();
    const error = $('settings-error');
    let message = '';
    if (!validEndpoint(endpoint)) message = 'Pega una dirección completa que empiece con https://.';
    else if (!token) message = 'Pega la clave que te dieron para conectar la app.';
    else {
      try { localStorage.setItem(CONFIG_KEY, JSON.stringify({ endpoint, token })); }
      catch (_) { message = 'No se pudo guardar la conexión en este teléfono. Inténtalo de nuevo.'; }
    }
    if (message) {
      error.textContent = message;
      error.hidden = false;
      return;
    }
    clearError();
    settingsChanged = true;
    closeSettings();
    feedback('Conexión guardada.');
    sync();
  });

  $('export').addEventListener('click', () => {
    const data = readIdeas().list.map(({id, fecha, texto, origen, estado}) => ({id, fecha, texto, origen, estado}));
    const blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ideas-del-libro-' + fechaChihuahua().slice(0, 10) + '.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('retry').addEventListener('click', () => sync());
  window.addEventListener('online', () => {
    onlineRetry = true;
    sync();
  });
  window.addEventListener('offline', render);
  document.addEventListener('visibilitychange', () => {
    if (recognition && document.visibilityState === 'hidden') {
      detachRecognition();
      speechHint('');
      storeDraft();
    }
    if (document.visibilityState === 'visible') {
      render();
      sync('visible');
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) { render(); sync(); }
  });
  window.addEventListener('pagehide', () => {
    if (recognition) detachRecognition();
    if (idea.value || interim) storeDraft();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === CONFIG_KEY || event.key.startsWith(PREFIX)) render();
  });

  try {
    idea.value = localStorage.getItem(DRAFT_KEY) || '';
    if (idea.value) $('draft-status').textContent = 'Borrador guardado';
  } catch (_) {
    feedback('El almacenamiento del teléfono no está disponible. Abre la app en Chrome, fuera del modo incógnito.', true);
  }

  // Reset a restored history entry so a reload always starts on the capture screen.
  try { history.replaceState(null, ''); } catch (_) {}
  updateCounter();
  render();
  idea.focus({ preventScroll: true });
  sync();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {});
    });
  }
})();
