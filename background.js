// Toolbar button toggles the remote; "Trusted keys" mode sends real key
// presses through the Chrome DevTools protocol (chrome.debugger).
const attached = new Set();

chrome.action.onClicked.addListener(async () => {
  const { visible = true } = await chrome.storage.local.get('visible');
  await chrome.storage.local.set({ visible: !visible });
});

chrome.debugger.onDetach.addListener(({ tabId }) => attached.delete(tabId));
chrome.tabs.onRemoved.addListener((tabId) => attached.delete(tabId));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'trustedKey') {
    sendTrustedKey(sender.tab.id, msg.key).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: err.message || String(err) }),
    );
    return true;
  }
  if (msg.type === 'detachAll') {
    for (const tabId of attached) chrome.debugger.detach({ tabId }).catch(() => {});
    attached.clear();
  }
});

async function ensureAttached(tabId) {
  if (attached.has(tabId)) return;
  try {
    await chrome.debugger.attach({ tabId }, '1.3');
  } catch (err) {
    // The service worker may have restarted while still attached.
    if (!/already attached/i.test(err.message)) throw err;
  }
  attached.add(tabId);
  // Keep the page focused even when DevTools or another window has OS focus,
  // so the app keeps receiving key presses from the remote.
  await chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
}

async function sendTrustedKey(tabId, k) {
  await ensureAttached(tabId);
  const target = { tabId };
  const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode };
  const down = k.text
    ? { ...base, type: 'keyDown', text: k.text, unmodifiedText: k.text }
    : { ...base, type: 'rawKeyDown' };
  await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', down);
  await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
}
