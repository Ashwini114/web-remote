// Runs in the page's own JS world so the synthetic KeyboardEvents carry the
// legacy keyCode / which values that TV apps (LG, Samsung) check. Properties
// defined from the isolated content-script world would not be visible here.
(() => {
  if (window.__webRemoteMain) return;
  window.__webRemoteMain = true;

  const HOST_ID = 'web-remote-ext-host';
  let lastFocus = null;  // last page element (outside the remote) that had focus

  window.addEventListener('focusin', (e) => {
    const path = e.composedPath();
    if (!path.some((n) => n.id === HOST_ID)) lastFocus = path[0];
  }, true);

  // querySelector that also searches open shadow roots (DevTools' UI lives in them).
  function deepQuery(root, sel) {
    const hit = root.querySelector(sel);
    if (hit) return hit;
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) { const r = deepQuery(el.shadowRoot, sel); if (r) return r; }
    }
    return null;
  }

  function deepActive() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    // While the user types in the remote's own text box, keys belong to the page element
    // that had focus before (on a DevTools page: the device screencast).
    if (a && a.id === HOST_ID) {
      const screencast = deepQuery(document, '.screencast canvas, .screencast-canvas-container canvas');
      if (screencast) return screencast;
      if (lastFocus && lastFocus.isConnected) return lastFocus;
    }
    return a && a !== document.documentElement ? a : document.body || document.documentElement;
  }

  function fire(target, type, d, charCode = 0) {
    const e = new KeyboardEvent(type, {
      key: d.key, code: d.code, keyCode: d.keyCode, which: d.keyCode, charCode,
      bubbles: true, cancelable: true, composed: true, view: window,
    });
    const code = type === 'keypress' ? charCode : d.keyCode;
    for (const p of ['keyCode', 'which']) Object.defineProperty(e, p, { get: () => code });
    Object.defineProperty(e, 'charCode', { get: () => charCode });
    return target.dispatchEvent(e);
  }

  // ------------------------------------------------------------ device link (DevTools page)
  // On a DevTools inspector page (e.g. a webOS TV's remote debugger), the app's DOM is on the
  // device, reachable only through the inspector's own protocol WebSocket. Wrap WebSocket so we
  // can borrow that connection and ask the device for its focused field. Our requests use ids
  // from 900000000 up, and their responses are hidden from DevTools.
  const OUR_ID = 900000000;
  let devSock = null, seq = 0;
  const pending = new Map();
  const NativeWS = window.WebSocket;
  if (NativeWS) {
    const send = NativeWS.prototype.send;
    class WS extends NativeWS {
      constructor(url, protocols) {
        super(url, protocols);
        if (!/\/devtools\//.test(String(url))) return;
        devSock = this;
        this.addEventListener('message', (e) => {
          if (typeof e.data !== 'string' || !/"id":9\d{8}[,}]/.test(e.data.slice(0, 64) + e.data.slice(-32))) return;
          let msg;
          try { msg = JSON.parse(e.data); } catch { return; }
          if (!(msg.id >= OUR_ID)) return;
          e.stopImmediatePropagation();
          const cb = pending.get(msg.id);
          pending.delete(msg.id);
          if (cb) cb(msg);
        });
      }
    }
    window.WebSocket = WS;

    window.__webRemoteCdp = (method, params, cb) => {
      if (!devSock || devSock.readyState !== 1) return cb(null);
      const id = OUR_ID + (++seq % 90000000);
      pending.set(id, cb);
      send.call(devSock, JSON.stringify({ id, method, params }));
      setTimeout(() => { if (pending.delete(id)) cb(null); }, 2000);
    };
  }

  // Runs on the device (old webOS Chromium too, so plain ES5): finds its focused text field.
  const FIND_FIELD = `var a=document.activeElement;
    while(a&&a.shadowRoot&&a.shadowRoot.activeElement)a=a.shadowRoot.activeElement;
    var t=a&&a.tagName;
    if(!a||a===document.body||!(a.isContentEditable||t==='TEXTAREA'||(t==='INPUT'&&/^(text|search|email|url|tel|password|number)$/.test(a.type||'text'))))a=null;`;
  const DEVICE_FIELD = `(function(){${FIND_FIELD}
    if(!a)return null;
    return {value:a.isContentEditable?a.textContent:a.value,
      label:a.getAttribute('aria-label')||a.placeholder||a.name||a.id||a.tagName.toLowerCase()};
  })()`;
  // Replaces the device field's text the way React/Vue expect: native value setter + input event.
  const deviceSet = (v) => `(function(v){${FIND_FIELD}
    if(!a)return false;
    if(a.isContentEditable)a.textContent=v;
    else{var d=Object.getOwnPropertyDescriptor(a.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value');
      if(d&&d.set)d.set.call(a,v);else a.value=v;
      try{a.setSelectionRange(v.length,v.length);}catch(e){}}
    var ev;try{ev=new Event('input',{bubbles:true});}catch(e){ev=document.createEvent('Event');ev.initEvent('input',true,false);}
    a.dispatchEvent(ev);return true;
  })(${JSON.stringify(v)})`;

  const evaluate = (expression, cb) => {
    if (!window.__webRemoteCdp) return cb(undefined);
    window.__webRemoteCdp('Runtime.evaluate', { expression, returnByValue: true }, (m) => {
      const r = m && m.result && m.result.result;
      cb(!r || m.result.exceptionDetails ? undefined : r.value);
    });
  };
  const reply = (d) => window.dispatchEvent(new CustomEvent('webremote:device-state', { detail: JSON.stringify(d) }));

  window.addEventListener('webremote:device-read', (ev) => {
    let q = {};
    try { q = JSON.parse(ev.detail) || {}; } catch {}
    evaluate(DEVICE_FIELD, (v) => reply(v === undefined ? { connected: false, gen: q.gen } : { connected: true, field: v || null, gen: q.gen }));
  });

  window.addEventListener('webremote:device-write', (ev) => {
    let q;
    try { q = JSON.parse(ev.detail); } catch { return; }
    evaluate(deviceSet(String(q.value)), () => {});
  });

  window.addEventListener('webremote:key', (ev) => {
    let d;
    try { d = JSON.parse(ev.detail); } catch { return; }
    const target = deepActive();
    let prevented = !fire(target, d.type, d, d.type === 'keypress' ? d.charCode || 0 : 0);
    if (d.type === 'keydown' && !prevented && d.key === 'Enter') prevented = !fire(target, 'keypress', d, 13);
    document.documentElement.setAttribute('data-webremote-prevented', prevented ? '1' : '0');
  });
})();
