# Web Remote (Chrome extension)

A TV-style remote pinned to the bottom-right of every page.

## Install

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select this `web-remote` folder
4. Open any page (or `test-page.html` from this folder) — the remote appears bottom-right.
   Click the extension's toolbar icon to show/hide it.

> To use it on local `file://` pages, enable **Allow access to file URLs** on the extension's details page.

## Buttons and key codes

| Button    | key          | keyCode | Same on LG / Samsung / laptop |
|-----------|--------------|---------|-------------------------------|
| ▲ Up      | `ArrowUp`    | 38      | yes |
| ▼ Down    | `ArrowDown`  | 40      | yes |
| ◀ Left    | `ArrowLeft`  | 37      | yes |
| ▶ Right   | `ArrowRight` | 39      | yes |
| OK / Enter| `Enter`      | 13      | yes |
| ⌫ Backspace | `Backspace` | 8      | yes |
| ↩ Back    | Laptop: `Escape` 27 · LG webOS: `GoBack` 461 · Samsung Tizen: `XF86Back` 10009 | — | pick with the dropdown |

Events carry `key`, `code`, `keyCode` and `which`, so both modern and legacy (`e.keyCode === 461`) handlers work.
Edit `keymap.js` to change any mapping (e.g. make laptop Back send Backspace 8).

## Text box

Click an input/textarea/contenteditable on the page, then type in the remote's box: the page field mirrors it
live (works with React/Vue/Angular inputs). The status line shows which field is linked.
Pressing Enter in the remote box sends Enter to the page field (submits search forms).

### Remote device (webOS DevTools screencast)

When the remote runs inside a DevTools inspector page (for example a webOS TV's remote debugger at
`http://<tv-ip>:9998`), the app you see is a screencast of the TV, and its input fields exist on the TV, not
in this page. Typing in the remote box then sends each character, and Backspace for deletions, as key presses
to the screencast, and DevTools forwards them to the field that is focused on the device. The status line reads
"Typing goes to the device screen". ⌫ with an empty box deletes a character on the device.

The remote also reads the field that is focused on the device, using the inspector page's own DevTools
protocol connection. It shows that field's text in the remote box, and the status line reads
"Typing into: <field> (device)". Text typed with the TV's own keyboard or another remote appears in the box
within about half a second. While a device field is linked this way, edits in the remote box (typing,
deleting, clearing) set that field's value directly, so they don't depend on where the device's caret is.

## How keys reach the page

**Default mode** — dispatches `keydown`/`keyup` to the focused element. Pages that listen for keys (TV apps,
players, SPAs, games) react directly. Because synthetic events don't trigger browser defaults, the remote
emulates them when the page doesn't call `preventDefault()`:

- Arrows: move focus to the nearest element in that direction (with a blue highlight); with nothing focused,
  ▲/▼ scroll the page and ◀/▶ start navigation. In a text field ◀/▶ move the caret, then leave the field at its edge.
- OK/Enter: clicks the focused element, submits the form from an input, newline in a textarea.
- Backspace: deletes in the focused field.
- Back: `history.back()`.
- Holding a button auto-repeats.

**Trusted mode** (checkbox) — sends real key presses through `chrome.debugger`, so the browser handles them
exactly like physical keys (`isTrusted: true`). Chrome shows a "started debugging this browser" banner while
it is on; untick it to detach.

## Notes

- The remote lives in the top frame only; fields inside iframes aren't linked.
- Drag the remote by its title bar; `–` minimises it. Position, mode and visibility are remembered.
- Chrome pages (`chrome://…`, Web Store) don't allow extensions, so the remote won't appear there.
