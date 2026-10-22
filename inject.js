// Runs in the page's own JS world so the synthetic KeyboardEvents carry the
// legacy keyCode / which values that TV apps (LG, Samsung) check. Properties
// defined from the isolated content-script world would not be visible here.
(() => {
  if (window.__webRemoteMain) return;
  window.__webRemoteMain = true;

  function deepActive() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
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

  window.addEventListener('webremote:key', (ev) => {
    let d;
    try { d = JSON.parse(ev.detail); } catch { return; }
    const target = deepActive();
    let prevented = !fire(target, d.type, d);
    if (d.type === 'keydown' && !prevented && d.key === 'Enter') prevented = !fire(target, 'keypress', d, 13);
    document.documentElement.setAttribute('data-webremote-prevented', prevented ? '1' : '0');
  });
})();
