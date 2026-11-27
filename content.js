// On-screen remote: UI, focus tracking, text mirroring and key dispatch.
(() => {
  if (window.top !== window || window.__webRemoteLoaded) return;
  window.__webRemoteLoaded = true;

  const { KEYS, BACK_KEYS } = window.WEB_REMOTE_KEYMAP;
  const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);
  const FOCUSABLE = 'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const DEFAULTS = { visible: true, mode: 'laptop', trusted: false, minimized: false, pos: null };
  // A DevTools inspector page (e.g. a webOS TV's remote debugger at http://<tv>:9998), where the
  // app is a screencast of the device: its DOM is on the TV, not here, so text has to be sent
  // to the device as key presses through the screencast instead of written into a local field.
  const SCREENCAST = /devtools|inspector/i.test(location.pathname) || /[?&]wss?=/.test(location.search);

  let settings = { ...DEFAULTS };
  let lastTarget = null;   // the page's focused editable element we mirror into
  let writing = false;     // true while we write into lastTarget ourselves
  let highlighted = null;  // element outlined after remote navigation
  let lastPageFocus = null; // last element focused in the page (keys go back here)

  // ---------------------------------------------------------------- UI
  const host = document.createElement('div');
  host.id = 'web-remote-ext-host';
  host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
      .remote { width: 188px; background: linear-gradient(#24252b, #1a1b1f); color: #e8e8ea; border-radius: 24px;
        padding: 10px 12px 12px; box-shadow: 0 12px 32px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.07);
        user-select: none; font-size: 12px; }
      .bar { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; cursor: grab; touch-action: none; }
      .bar:active { cursor: grabbing; }
      .title { flex: 1; white-space: nowrap; font-weight: 600; color: #9a9ca3; letter-spacing: .03em; }
      select { background: #2c2d33; color: #e8e8ea; border: 1px solid #3c3d44; border-radius: 6px; font-size: 11px; padding: 2px 3px; }
      .min { width: 22px; height: 22px; border-radius: 6px; background: #2c2d33; font-size: 14px; line-height: 1; }
      .text { display: block; width: 100%; height: 30px; border-radius: 10px; border: 1px solid #3c3d44; background: #0f1013;
        color: #fff; padding: 0 10px; font-size: 13px; outline: none; }
      .text:focus { border-color: #5b8cff; }
      .status { margin: 4px 2px 10px; color: #7d7f86; font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .status.on { color: #7fd19b; }
      .status.err { color: #ff8a8a; }
      button { border: 0; background: transparent; color: #e8e8ea; cursor: pointer; border-radius: 12px; font-size: 14px; padding: 0; }
      button:hover { background: #3a3c45; }
      button.pressed { background: #5b8cff !important; color: #fff; }
      .dpad { position: relative; width: 156px; height: 156px; margin: 0 auto 10px; border-radius: 50%;
        background: #2c2d33; box-shadow: inset 0 2px 8px rgba(0,0,0,.55); }
      .dpad button { position: absolute; }
      .up, .down { left: 51px; width: 54px; height: 44px; }
      .up { top: 5px; } .down { bottom: 5px; }
      .left, .right { top: 51px; width: 44px; height: 54px; }
      .left { left: 5px; } .right { right: 5px; }
      .ok { left: 48px; top: 48px; width: 60px; height: 60px; border-radius: 50%; background: #41434c; font-weight: 600; font-size: 13px; }
      .row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
      .row button { background: #2c2d33; height: 32px; font-size: 12px; }
      .foot { display: flex; justify-content: space-between; align-items: center; margin-top: 9px; font-size: 10.5px; color: #7d7f86; gap: 6px; }
      .foot label { display: flex; align-items: center; gap: 4px; cursor: pointer; }
      .readout { font-family: ui-monospace, Menlo, monospace; text-align: right; white-space: nowrap; }
      .minimized .body { display: none; }
      .minimized .bar { margin-bottom: 0; }
      .hl { position: fixed; pointer-events: none; border: 3px solid #5b8cff; border-radius: 6px;
        box-shadow: 0 0 0 3px rgba(91,140,255,.3); transition: all .12s ease; }
    </style>
    <div class="hl" hidden></div>
    <div class="remote">
      <div class="bar" title="Drag to move">
        <span class="title">⋮⋮ Remote</span>
        <select class="mode" title="Key codes for the Back button">
          ${Object.entries(BACK_KEYS).map(([id, k]) => `<option value="${id}">${k.label}</option>`).join('')}
        </select>
        <button class="min" title="Minimise">–</button>
      </div>
      <div class="body">
        <input class="text" type="text" placeholder="Type here…" autocomplete="off" spellcheck="false">
        <div class="status">No input focused on the page</div>
        <div class="dpad">
          <button class="up" data-key="up" title="Up (38)">▲</button>
          <button class="left" data-key="left" title="Left (37)">◀</button>
          <button class="ok" data-key="enter" title="OK / Enter (13)">OK</button>
          <button class="right" data-key="right" title="Right (39)">▶</button>
          <button class="down" data-key="down" title="Down (40)">▼</button>
        </div>
        <div class="row">
          <button data-key="back" title="Back">↩ Back</button>
          <button data-key="backspace" title="Backspace (8)">⌫</button>
          <button data-key="enter" title="Enter (13)">Enter</button>
        </div>
        <div class="foot">
          <label title="Send real (trusted) key presses via Chrome's debugger. Chrome shows a banner while active."><input class="trusted" type="checkbox">Trusted</label>
          <span class="readout">—</span>
        </div>
      </div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  const remoteEl = $('.remote'), textEl = $('.text'), statusEl = $('.status'), readoutEl = $('.readout');
  const modeEl = $('.mode'), trustedEl = $('.trusted'), minEl = $('.min'), hlEl = $('.hl');
  document.documentElement.appendChild(host);

  // Keep page focus where it is when remote buttons are clicked.
  root.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  // Keys typed in the remote box must not reach page shortcuts (e.g. video players).
  for (const type of ['keydown', 'keyup', 'keypress']) root.addEventListener(type, (e) => e.stopPropagation());

  // Press, plus auto-repeat while held.
  let repeatTimer = null;
  const stopRepeat = () => {
    clearTimeout(repeatTimer); clearInterval(repeatTimer); repeatTimer = null;
    root.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'));
  };
  root.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('[data-key]');
    if (!btn || e.button !== 0) return;
    e.preventDefault();
    btn.classList.add('pressed');
    const name = btn.dataset.key;
    pressKey(name);
    if (name !== 'enter' && name !== 'back') {
      repeatTimer = setTimeout(() => { repeatTimer = setInterval(() => pressKey(name), 90); }, 400);
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(type, stopRepeat, true);
  window.addEventListener('blur', stopRepeat);

  minEl.addEventListener('click', () => save({ minimized: !settings.minimized }));
  // The dropdown and checkbox must not keep focus, or remote keys would land on them.
  modeEl.addEventListener('change', () => { save({ mode: modeEl.value }); returnFocusToPage(); });
  trustedEl.addEventListener('change', () => {
    save({ trusted: trustedEl.checked });
    if (!trustedEl.checked) chrome.runtime.sendMessage({ type: 'detachAll' });
    returnFocusToPage();
  });

  // Dragging by the title bar.
  $('.bar').addEventListener('pointerdown', (e) => {
    if (e.target.closest('select, button')) return;
    const r = host.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const bar = e.currentTarget;
    bar.setPointerCapture(e.pointerId);
    const move = (ev) => placeAt(ev.clientX - dx, ev.clientY - dy);
    const up = () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      const p = host.getBoundingClientRect();
      save({ pos: { x: p.left, y: p.top } });
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
  });

  function placeAt(x, y) {
    const r = host.getBoundingClientRect();
    x = Math.min(Math.max(0, x), innerWidth - r.width);
    y = Math.min(Math.max(0, y), innerHeight - r.height);
    Object.assign(host.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
  }

  function applySettings() {
    host.style.display = settings.visible ? '' : 'none';
    modeEl.value = settings.mode in BACK_KEYS ? settings.mode : 'laptop';
    trustedEl.checked = !!settings.trusted;
    remoteEl.classList.toggle('minimized', !!settings.minimized);
    minEl.textContent = settings.minimized ? '+' : '–';
    if (settings.pos) placeAt(settings.pos.x, settings.pos.y);
    else Object.assign(host.style, { left: 'auto', top: 'auto', right: '16px', bottom: '16px' });
  }

  function save(patch) {
    settings = { ...settings, ...patch };
    applySettings();
    chrome.storage.local.set(patch);
  }

  chrome.storage.local.get(DEFAULTS, (s) => { settings = { ...DEFAULTS, ...s }; applySettings(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [k, { newValue }] of Object.entries(changes)) settings[k] = newValue ?? DEFAULTS[k];
    applySettings();
  });
  window.addEventListener('resize', () => settings.pos && placeAt(settings.pos.x, settings.pos.y));

  // ---------------------------------------------------------------- focus tracking
  const isTextInput = (el) => el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TEXT_INPUT_TYPES.has(el.type));
  const isEditable = (el) => !!el && el.nodeType === 1 && !el.disabled && !el.readOnly && (el.isContentEditable || isTextInput(el));
  const liveTarget = () => (lastTarget && lastTarget.isConnected ? lastTarget : null);
  // Fields we can mirror text into. TV apps often mark inputs readonly to suppress the
  // native keyboard and fill them from their own on-screen keyboard, so allow those too.
  const canMirror = (el) => !!el && el.nodeType === 1 && !el.disabled && (el.isContentEditable || isTextInput(el));
  const EDITABLE_SEL = 'input, textarea, [contenteditable=""], [contenteditable="true"]';

  // TV apps (spatial-navigation libraries) often "select" a field with a class or data
  // attribute only, without DOM focus. These are the markers we recognise.
  const FOCUS_CLASS = /focus|selected|highlight|(^|[_-])active([_-]|$)/i;
  const NOT_FOCUS_CLASS = /un-?focus|not-?focus|no-?focus|un-?selected|not-?selected|focusable|inactive/i;
  function looksFocused(el) {
    if (el.matches(':focus-within')) return true;
    for (const a of ['data-focused', 'data-focus', 'data-selected', 'aria-selected', 'data-active'])
      if (el.getAttribute(a) === 'true' || el.getAttribute(a) === '') return true;
    for (const c of el.classList) if (FOCUS_CLASS.test(c) && !NOT_FOCUS_CLASS.test(c)) return true;
    return false;
  }

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  // The field the user means right now: DOM focus first, then a focused wrapper
  // around a single field, then a field the app highlights with virtual focus.
  // Returns { el, virtual } or null.
  function detectTarget() {
    const a = pageFocus();
    if (a && canMirror(a)) return { el: a, virtual: false };
    if (SCREENCAST) return null;  // DevTools' own UI: only link fields the user really focused
    const scope = a || document;
    const fields = [...scope.querySelectorAll(EDITABLE_SEL)].filter((f) => canMirror(f) && isVisible(f));
    if (a && fields.length === 1) return { el: fields[0], virtual: true };  // focused wrapper
    if (a && !fields.length) return null;  // DOM focus is on a button/link etc.
    let best = null, bestDepth = Infinity;
    for (const f of fields) {
      let n = f;
      for (let depth = 0; depth <= 4 && n && n !== scope && n !== document.body; depth++, n = n.parentElement) {
        if (depth < bestDepth && looksFocused(n)) { best = f; bestDepth = depth; break; }
      }
    }
    return best ? { el: best, virtual: true } : null;
  }

  let targetVirtual = false;  // lastTarget is selected by the app but not DOM-focused
  function refreshTarget() {
    if (document.activeElement === host || document.hidden) return;  // don't swap while typing in the remote
    const d = detectTarget();
    const virtual = !!(d && d.virtual), modeChanged = virtual !== targetVirtual;
    targetVirtual = virtual;
    setTarget(d ? d.el : null);
    if (d && d.el === lastTarget && modeChanged) setStatus(describe(d.el), 'on');
  }

  // Focused element in the page (through open shadow roots), ignoring the remote.
  function pageFocus() {
    let a = document.activeElement;
    while (a && a !== host && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a && a !== host && a !== document.body && a !== document.documentElement ? a : null;
  }

  function describe(el) {
    const label = el.getAttribute('aria-label') || el.placeholder || el.name || el.id || (el.isContentEditable ? 'editor' : el.type || 'input');
    return `Typing into: ${label}${el === pageFocus() ? '' : ' (selected)'}`;
  }

  function setStatus(text, cls = '') { statusEl.textContent = text; statusEl.className = 'status ' + cls; }

  function setTarget(el) {
    if (el === lastTarget) return;
    if (lastTarget) lastTarget.removeEventListener('input', onTargetInput);
    lastTarget = el;
    if (el) {
      el.addEventListener('input', onTargetInput);
      textEl.value = getValue(el);
      setStatus(describe(el), 'on');
    } else {
      textEl.value = '';
      if (SCREENCAST) setStatus('Typing goes to the device screen', 'on');
      else setStatus('No input focused on the page');
    }
    sentText = textEl.value;
  }

  function onTargetInput() { if (!writing) syncFromTarget(); }
  function syncFromTarget() { const t = liveTarget(); if (t && document.activeElement !== host) textEl.value = getValue(t); }

  document.addEventListener('focusin', (e) => {
    const path = e.composedPath();
    if (path.includes(host)) return;
    const t = path[0];
    lastPageFocus = t;
    refreshTarget();
    if (t !== highlighted) hideHighlight();
  }, true);

  document.addEventListener('focusout', (e) => {
    if (e.relatedTarget) return;
    setTimeout(refreshTarget, 0);
  }, true);

  // Virtual focus moves without any focus events, and real focus changes made while the
  // window lacks OS focus (e.g. DevTools focused) don't fire them either, so also poll.
  setInterval(refreshTarget, 300);

  document.addEventListener('mousedown', (e) => {
    if (e.composedPath().includes(host)) return;
    hideHighlight();
    lastPageFocus = null;  // a page click decides focus itself; focusin records it
  }, true);

  // Hands keyboard focus from the remote back to the page (the TV app's viewport),
  // so both synthetic and trusted keys reach the page instead of the remote's controls.
  function returnFocusToPage() {
    if (document.activeElement !== host) return;
    // Don't DOM-focus a virtually selected field: that would fight the app's own navigation.
    const t = lastPageFocus && lastPageFocus.isConnected ? lastPageFocus : targetVirtual ? null : liveTarget();
    if (t) t.focus({ preventScroll: true });
    if (document.activeElement === host && root.activeElement) root.activeElement.blur();
  }

  // ---------------------------------------------------------------- text mirroring
  function getValue(el) { return el.isContentEditable ? el.innerText : el.value; }

  function setNativeValue(el, v) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);  // bypasses React's value tracker
  }

  function fireInput(el, inputType = 'insertText') {
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType }));
  }

  function setValue(el, v) {
    writing = true;
    try {
      if (el.isContentEditable) el.innerText = v;
      else setNativeValue(el, v);
      fireInput(el);
    } finally { writing = false; }
  }

  textEl.addEventListener('input', () => {
    if (!liveTarget()) {
      const d = detectTarget(), typed = textEl.value;
      if (d) { targetVirtual = d.virtual; setTarget(d.el); textEl.value = typed; }
    }
    const t = liveTarget();
    if (t) setValue(t, textEl.value);
    else if (SCREENCAST) typeToDevice(textEl.value);
    else setStatus('Click an input on the page first', 'err');
  });

  // ---------------------------------------------------------------- typing through a screencast
  let sentText = '';  // what the remote box held when we last sent keys to the device
  let lastTypedAt = 0;
  let deviceField = null;  // { value, label } of the field focused on the device, if known
  let deviceGen = 0;       // bumped on every write, so reads sent before it are ignored

  // Mirror the device's focused field into the remote box. inject.js reads it over the
  // DevTools page's own protocol connection to the device.
  if (SCREENCAST) {
    window.addEventListener('webremote:device-state', (e) => {
      let d;
      try { d = JSON.parse(e.detail); } catch { return; }
      if (!d.connected || liveTarget() || d.gen !== deviceGen) return;
      // Our keys may not have reached the device yet: don't overwrite what was just typed.
      if (Date.now() - lastTypedAt < 800) return;
      const f = d.field;
      if (f) {
        if (textEl.value !== f.value) textEl.value = f.value;
        sentText = f.value;
        setStatus(`Typing into: ${f.label} (device)`, 'on');
      } else if (deviceField) {
        textEl.value = sentText = '';
        setStatus('Typing goes to the device screen', 'on');
      }
      deviceField = f;
    });
    setInterval(() => { if (!document.hidden) window.dispatchEvent(new CustomEvent('webremote:device-read', { detail: JSON.stringify({ gen: deviceGen }) })); }, 400);
  }

  function charKey(ch) {
    const up = ch.toUpperCase();
    if (/^[a-z]$/i.test(ch)) return { key: ch, code: 'Key' + up, keyCode: up.charCodeAt(0) };
    if (/^[0-9]$/.test(ch)) return { key: ch, code: 'Digit' + ch, keyCode: ch.charCodeAt(0) };
    if (ch === ' ') return { key: ch, code: 'Space', keyCode: 32 };
    return { key: ch, code: '', keyCode: 0 };
  }

  // Sends the difference between what was sent before and the box's new value: Backspace
  // for removed characters, then the added ones (assumes the device caret is at the end).
  function typeToDevice(value) {
    // With a device field known, set its value directly: exact, and independent of the caret.
    if (deviceField) {
      deviceGen++;
      window.dispatchEvent(new CustomEvent('webremote:device-write', { detail: JSON.stringify({ value }) }));
      sentText = value;
      lastTypedAt = Date.now();
      return;
    }
    let p = 0;
    while (p < sentText.length && p < value.length && sentText[p] === value[p]) p++;
    for (let i = sentText.length; i > p; i--) { dispatchKey('keydown', KEYS.backspace); dispatchKey('keyup', KEYS.backspace); }
    for (const ch of value.slice(p)) {
      const k = charKey(ch);
      dispatchKey('keydown', k);
      dispatchKey('keypress', { ...k, charCode: ch.codePointAt(0) });
      dispatchKey('keyup', k);
    }
    sentText = value;
    lastTypedAt = Date.now();
    if (!deviceField) setStatus('Typing goes to the device screen', 'on');
    // The screencast grabs focus when it receives keys; keep typing in the remote box.
    if (root.activeElement !== textEl) textEl.focus({ preventScroll: true });
  }
  textEl.addEventListener('change', () => { const t = liveTarget(); if (t) t.dispatchEvent(new Event('change', { bubbles: true })); });
  textEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pressKey('enter'); } });

  // ---------------------------------------------------------------- key dispatch
  const keyFor = (name) => (name === 'back' ? BACK_KEYS[settings.mode] || BACK_KEYS.laptop : KEYS[name]);

  function dispatchKey(type, k) {
    window.dispatchEvent(new CustomEvent('webremote:key', {
      detail: JSON.stringify({ type, key: k.key, code: k.code, keyCode: k.keyCode, charCode: k.charCode || 0 }),
    }));
    const prevented = document.documentElement.getAttribute('data-webremote-prevented') === '1';
    document.documentElement.removeAttribute('data-webremote-prevented');
    return prevented;
  }

  async function pressKey(name) {
    const k = keyFor(name);
    readoutEl.textContent = `${k.key} · ${k.keyCode}`;
    readoutEl.title = `key="${k.key}" keyCode=${k.keyCode}`;

    const remoteFocused = document.activeElement === host;
    // Backspace while typing in the remote box edits that box, which mirrors to the page.
    // (With an empty box on a screencast, send a real Backspace to delete text already on the device.)
    if (remoteFocused && name === 'backspace' && !(SCREENCAST && !liveTarget() && !textEl.value)) {
      deleteBackward(textEl);
      textEl.dispatchEvent(new Event('input'));
      return;
    }
    // Other keys act on the page, so hand focus back to it.
    if (remoteFocused) {
      const t = liveTarget();
      if (name === 'enter' && t && root.activeElement === textEl) t.dispatchEvent(new Event('change', { bubbles: true }));
      returnFocusToPage();
    }

    if (settings.trusted) {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'trustedKey', key: k });
        if (!res || !res.ok) setStatus('Trusted keys failed: ' + (res && res.error), 'err');
      } catch (err) {
        setStatus('Trusted keys failed: ' + err.message, 'err');
      }
      setTimeout(() => { refreshTarget(); syncFromTarget(); }, 50);
      return;
    }

    const el = pageFocus() || document.body;
    const prevented = dispatchKey('keydown', k);
    if (!prevented) defaultAction(name, el);
    dispatchKey('keyup', k);
    syncFromTarget();
    setTimeout(refreshTarget, 50);  // let the app re-render its selection first
  }

  // Synthetic key events don't trigger the browser's built-in behaviour, so
  // emulate it when the page didn't handle (preventDefault) the key itself.
  function defaultAction(name, el) {
    if (name === 'back') { history.back(); return; }

    if (el.tagName === 'SELECT' && (name === 'up' || name === 'down')) {
      const i = el.selectedIndex + (name === 'up' ? -1 : 1);
      if (i >= 0 && i < el.options.length) {
        el.selectedIndex = i;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    if (isEditable(el) && (el.isContentEditable ? editRich(name) : editText(el, name))) return;

    if (name === 'enter') { if (el !== document.body) el.click(); return; }
    if (name === 'backspace') return;
    if (!moveFocus(name, pageFocus())) scrollPage(name, el);
  }

  // Returns true when the key was consumed by the text field.
  function editText(el, name) {
    let start = null, end = null;
    try { start = el.selectionStart; end = el.selectionEnd; } catch { /* unsupported type */ }
    switch (name) {
      case 'left':
      case 'right': {
        if (start === null) return false;
        const atEdge = name === 'left' ? start === 0 && end === 0 : end === el.value.length && start === end;
        if (atEdge) return false;  // at the edge: move to the neighbouring element, like a TV
        const pos = start !== end ? (name === 'left' ? start : end) : start + (name === 'left' ? -1 : 1);
        el.setSelectionRange(pos, pos);
        return true;
      }
      case 'up':
      case 'down':
        if (el.type === 'number') {
          name === 'up' ? el.stepUp() : el.stepDown();
          fireInput(el);
          return true;
        }
        return false;
      case 'backspace':
        deleteBackward(el);
        fireInput(el, 'deleteContentBackward');
        return true;
      case 'enter':
        if (el.tagName === 'TEXTAREA') {
          el.setRangeText('\n', start, end, 'end');
          fireInput(el, 'insertLineBreak');
        } else if (el.form) {
          el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
        }
        return true;
    }
    return false;
  }

  function deleteBackward(el) {
    let s = null, e = null;
    try { s = el.selectionStart; e = el.selectionEnd; } catch { /* unsupported type */ }
    if (s === null) { setNativeValue(el, el.value.slice(0, -1)); return; }
    if (s === e) { if (s === 0) return; s -= 1; }
    el.setRangeText('', s, e, 'end');
  }

  function editRich(name) {
    const sel = getSelection();
    switch (name) {
      case 'left': sel.modify('move', 'backward', 'character'); return true;
      case 'right': sel.modify('move', 'forward', 'character'); return true;
      case 'up': sel.modify('move', 'backward', 'line'); return true;
      case 'down': sel.modify('move', 'forward', 'line'); return true;
      case 'backspace': document.execCommand('delete'); return true;
      case 'enter': document.execCommand('insertParagraph'); return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- spatial navigation
  function isFocusable(el) {
    if (el.disabled || el.closest('[inert]') || el === host) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  const gap = (a1, a2, b1, b2) => Math.max(0, b1 - a2, a1 - b2);

  // Moves focus to the nearest focusable element in the given direction.
  function moveFocus(dir, from) {
    const fr = from && from.getBoundingClientRect();
    if (!fr && (dir === 'up' || dir === 'down')) return false;  // nothing focused yet: scroll instead
    let best = null, bestScore = Infinity;
    for (const c of document.querySelectorAll(FOCUSABLE)) {
      if (c === from || (from && c.contains(from)) || !isFocusable(c)) continue;
      const r = c.getBoundingClientRect();
      let score;
      if (!fr) {
        // Start navigation at the top-left-most element in view.
        if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
        score = r.top * 4 + r.left;
      } else {
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const ox = fr.left + fr.width / 2, oy = fr.top + fr.height / 2;
        let main, cross;
        if (dir === 'right') { if (cx <= ox || r.right <= fr.right) continue; main = r.left - fr.right; cross = gap(fr.top, fr.bottom, r.top, r.bottom); }
        if (dir === 'left') { if (cx >= ox || r.left >= fr.left) continue; main = fr.left - r.right; cross = gap(fr.top, fr.bottom, r.top, r.bottom); }
        if (dir === 'down') { if (cy <= oy || r.bottom <= fr.bottom) continue; main = r.top - fr.bottom; cross = gap(fr.left, fr.right, r.left, r.right); }
        if (dir === 'up') { if (cy >= oy || r.top >= fr.top) continue; main = fr.top - r.bottom; cross = gap(fr.left, fr.right, r.left, r.right); }
        const centreOffset = dir === 'left' || dir === 'right' ? Math.abs(cy - oy) : Math.abs(cx - ox);
        score = Math.max(0, main) + cross * 3 + centreOffset * 0.1;
      }
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (!best) return false;
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    showHighlight(best);
    return true;
  }

  function scrollableAncestor(el, dx, dy) {
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (dy && /(auto|scroll|overlay)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight) return n;
      if (dx && /(auto|scroll|overlay)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth) return n;
    }
    return null;
  }

  function scrollPage(dir, el) {
    const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
    const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
    if (el === document.body) el = document.elementFromPoint(innerWidth / 2, innerHeight / 2) || el;
    const box = scrollableAncestor(el, dx, dy) || document.scrollingElement || document.documentElement;
    const amount = Math.round((dy ? innerHeight : innerWidth) * 0.25);
    box.scrollBy({ left: dx * amount, top: dy * amount, behavior: 'smooth' });
  }

  // ---------------------------------------------------------------- focus highlight
  function positionHighlight() {
    if (!highlighted || !highlighted.isConnected) return hideHighlight();
    const r = highlighted.getBoundingClientRect();
    Object.assign(hlEl.style, { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' });
  }
  function showHighlight(el) { highlighted = el; hlEl.hidden = false; positionHighlight(); }
  function hideHighlight() { highlighted = null; hlEl.hidden = true; }
  window.addEventListener('scroll', () => highlighted && positionHighlight(), true);
  window.addEventListener('resize', () => highlighted && positionHighlight());

  // Pick up an input that was already focused before the script loaded.
  refreshTarget();
})();
