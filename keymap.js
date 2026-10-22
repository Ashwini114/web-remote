// Key definitions sent by the remote.
//
// Arrows, Enter and Backspace use the same keyCodes on LG webOS, Samsung Tizen
// and desktop/laptop keyboards (they all follow the Windows virtual-key codes).
// Only the remote "Back" key differs between platforms, so it is chosen by the
// mode selector on the remote.
window.WEB_REMOTE_KEYMAP = {
  KEYS: {
    up:        { key: 'ArrowUp',    code: 'ArrowUp',    keyCode: 38 },
    down:      { key: 'ArrowDown',  code: 'ArrowDown',  keyCode: 40 },
    left:      { key: 'ArrowLeft',  code: 'ArrowLeft',  keyCode: 37 },
    right:     { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    enter:     { key: 'Enter',      code: 'Enter',      keyCode: 13, text: '\r' },
    backspace: { key: 'Backspace',  code: 'Backspace',  keyCode: 8 },
  },
  BACK_KEYS: {
    laptop:  { label: 'Laptop',  key: 'Escape',   code: 'Escape', keyCode: 27 },
    lg:      { label: 'LG',      key: 'GoBack',   code: '',       keyCode: 461 },
    samsung: { label: 'Samsung', key: 'XF86Back', code: '',       keyCode: 10009 },
  },
};
