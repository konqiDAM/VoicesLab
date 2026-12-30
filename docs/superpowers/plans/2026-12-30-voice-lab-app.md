# Voice Lab App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Blood Native scaffold into the Voice Lab app (Speak | Sing | Transcribe tabs over the LAN voice-lab APIs) as designed in `voice-lab/DESIGN.md` and `voice-lab/prototype.html`.

**Architecture:** Blood code in `src/*.blood` owns State/Msg/on/draw and draws native views (tabs, scroll, fields, buttons, SVG icons). WAV bytes cannot cross `v.fetch` (`response.text()` only), so a JS service `voice` in `voice.js` (wired in `index.js` via `services.add`) does POST/playback/recording/share and answers with small JSON objects; Blood calls it with `v.call`/`v.listen` and decodes the reply with `std.json`.

**Tech Stack:** Blood Native 0.2.2 (Expo SDK 58, RN 0.88.2), expo-audio (AudioStream WAV recording + createAudioPlayer), expo-sharing, expo-clipboard, Node `node --test` for the JS module.

**Spec:** `voice-lab/DESIGN.md`; visual/UX reference `voice-lab/prototype.html`; API reference `voice-lab/voice-lab-api.md`.

## Global Constraints

- App root is `/mnt/Windows/git/blood-native-app`. Edit only: `src/*.blood`, `index.js`, `voice.js`, `test/*.cjs`, `assets/*.png`, `package.json`, `app.json`. Never edit `.blood-native/` or `workspace.blood` (tool-generated).
- **Installed library is 0.2.2**: `.blood-native/native/*.blood` is the only authority for what exists (e.g. `Style` has no `selectable`; `/home/void/Projects/blood-native-reference/docs/GUIDE.md` and `examples/` are useful for syntax but may describe a newer version — check the installed file before using any field/function). Blood rules: `src/` files share namespace `app`; `priv fn` is file-local, `pub fn` is visible to all files; use `namespace app` at the top of every file.
- Run `npm test` (now `blood-native test && node --test test/`) after every change; `blood check` is the fast type check. Tests must pass with no `same key` failure (every key unique among siblings, task keys unique per scope).
- API host is `http://192.168.1.21`, no auth, LAN only. Endpoints and JSON keys are exact:
  - Speak: `POST http://192.168.1.21:5000/generate` body `{"text","voice","language"}` → WAV 24 kHz mono 16-bit.
  - Sing: `POST http://192.168.1.21:5003/sing` body `{"lyrics","voice","language","tune"}` → WAV 48 kHz mono 16-bit.
  - Transcribe: `POST http://192.168.1.21:5002/transcribe`, header `Content-Type: application/octet-stream`, raw audio bytes → JSON `{"text","duration_s","elapsed_ms"}`.
  - Languages `"english" | "spanish"`. Speak voices: english `eponine, eve, jane, mary, itskxtlyn`; spanish `candela, borja`. Sing voices (both languages): `chimera_female, chimera_male, chimera_child`. Tunes: `joyful, somber, playful, gentle, dreamy, twinkle` (default `joyful`). Limits: text ≤ 2000 chars, lyrics ≤ 1000 chars.
- User-visible strings are fixed by the spec: reach error `REACH` = `Couldn't reach Voice Lab at 192.168.1.21. Check you're on the home Wi-Fi.`; button labels `Generate`, `Sing`, `Generating…`, `Singing…`, `Retry`, `Copy`, `Share`, `Delete`, `Undo`, `Type instead`, `Continue`, `Tap to record`, `Save`, `Cancel`, `Regenerate`, `Open settings`; tab titles `Speak`, `Sing`, `Transcribe`; sizes/colors come only from `Look` in `src/theme.blood`.
- Colors (indigo, light/dark) are the DESIGN.md table values exactly; no color literals inside screen files (only `theme.blood` holds `native.rgb(...)`).
- Never print or expose credentials (`~/.config/opencode/service.json`, keys). No secrets exist in this app.
- JS bridge contract (Task 2) is frozen for Tasks 4–7: module name `voice`, methods `generate(url, payload, name) → {ok, uri, dur, error}`, `transcribe(url, uri) → {ok, text, dur, error}`, `play(uri) → true`, `stop() → true`, `share(uri, mime) → bool`, `recordStart() → {ok, uri, denied, error}`, `recordStop() → {ok, uri, denied, error}`, `recordCancel() → true`, `settings() → true`, `addListener(event, run)` with event `player` carrying `{playing, at, dur, done}`.

## Review Focus

- Generate retried or reply arriving after a tab switch: a reply to `v.call` must still land in the right Studio/State even when another tab is showing (tasks live at root, not inside `v.tab`).
- Blank or whitespace-only input, and double taps while busy: `Go` must be a no-op and never fire a second call.
- Undo lifetime: the snapshot expires with the 4 s toast; a newer delete/toast replaces it; a second Undo must be a no-op; Undo is drawn only while `s.snap.ok`.
- Delete or tab switch while playing: state `playing` must reset and `voice.stop` must be called so audio does not keep playing in the background.
- Transcript edits: the editable transcript field must write back to `transcribe.result.text` (Copy/Share use the edited text), and a whitespace-only "Type instead" save must be ignored.

---

### Task 1: Packages and app config

**Files:**
- Modify: `package.json`, `package-lock.json` (via expo install), `app.json`

**Interfaces:**
- Produces: `expo-audio`, `expo-sharing`, `expo-clipboard` installed; `expo-audio` config plugin with Android microphone permission for later dev/release builds.

- [ ] **Step 1: Install the packages**

Run in `/mnt/Windows/git/blood-native-app`:
```sh
npx expo install expo-audio expo-sharing expo-clipboard
```
Expected: `package.json` dependencies gain `expo-audio` (~58.0.12), `expo-sharing` (~58.0.25), `expo-clipboard` (~58.0.x).

- [ ] **Step 2: Add the expo-audio plugin to `app.json`**

In `expo.plugins`, after `"blood-native"` and before the `expo-splash-screen` entry, add:
```json
["expo-audio", { "microphonePermission": "Voice Lab records your voice to transcribe it.", "recordAudioAndroid": true, "enableBackgroundPlayback": false }]
```
Check the option names against `node_modules/expo-audio/app.plugin.js` (and the plugin build it imports); drop any key the plugin does not accept.

- [ ] **Step 3: Verify**

Run:
```sh
node -e "for (const p of ['expo-audio','expo-sharing','expo-clipboard']) console.log(p, require(p + '/package.json').version)"
npx expo config --type public > /dev/null && echo config-ok
npm test
```
Expected: three version lines, `config-ok`, the two existing starter tests pass.

- [ ] **Step 4: Commit**

```sh
git add package.json package-lock.json app.json
git commit -m "add expo-audio, expo-sharing, expo-clipboard and audio plugin config"
```

---

### Task 2: JS `voice` service (`voice.js`), entry wiring (`index.js`), Node tests

**Files:**
- Create: `voice.js`, `index.js`, `test/voice.test.cjs`
- Modify: `package.json` (`"main": "index.js"`, `"test": "blood-native test && node --test test/"`)

**Interfaces:**
- Produces the registered JS module `voice` with the methods listed in Global Constraints; `voice.js` exports `{ voiceModule, wavSeconds }` (CommonJS) where `voiceModule(deps)` takes `{ fetch, File, Paths, audio, sharing, linking }` (`File`/`Paths` from expo-file-system; `audio()`, `sharing()` return the required Expo modules; `linking()` returns `{ openSettings }`).
- Consumes: nothing from Blood yet.

- [ ] **Step 1: Write the failing tests `test/voice.test.cjs`**

Use `const test = require('node:test'); const assert = require('node:assert/strict'); const { voiceModule, wavSeconds } = require('../voice.js')`. Helpers:
- `makeWav(byteRate, dataBytes)`: 44-byte header + data; `RIFF`, size, `WAVE`, `fmt ` size 16, format 1, channels 1, sampleRate, byteRate at offset 28, blockAlign 2, bits 16, `data` + size.
- `fakeFetch(handler)` recording `(url, opts)`; `res(ok, body, json)`: `{ ok, status, arrayBuffer: async () => body.buffer, json: async () => json }`.
- `deps(over)` building `{ fetch, File, Paths: { cache: 'cache' }, audio, sharing, linking }`; a `FakeFile` class (`uri = 'file:///cache/' + name` for `(Paths.cache, name)` or the given uri, `write(bytes)` stores, `bytes()` returns, `exists`, `delete()`), and a fake audio module capturing stream options, `start/startFileRecordingAsync/stopFileRecordingAsync/stop/release`, `requestRecordingPermissionsAsync`, `setAudioModeAsync` calls, and `createAudioPlayer` returning a fake player with `addListener('playbackStatusUpdate', cb)`, `play`, `pause`, `seekTo`, `remove`.

Tests (names and assertions):
1. `wavSeconds reads the header`: `wavSeconds(makeWav(48000, 96000))` is `2` (within 1e-6); `wavSeconds(new Uint8Array(4))` is `0`.
2. `generate writes a wav and reports duration`: fetch returns `res(true, makeWav(24000, 48000))`; result `{ ok: true, uri: 'file:///cache/speak-1.wav', dur ≈ 1 }`; stored file bytes length equals the wav buffer length; request had method POST, `Content-Type: application/json`, body equals the payload string passed.
3. `generate returns the server error text`: fetch returns `res(false, null, { error: 'text too long (max 2000 characters)' }, 400)` → `{ ok: false, error: 'text too long (max 2000 characters)' }`; and with `json` throwing → `{ ok: false, error: '' }`.
4. `transcribe posts raw bytes and reads the transcript`: file has bytes; fetch checks `opts.method === 'POST'`, header `Content-Type: application/octet-stream`, `opts.body` is those bytes; returns `res(true, null, { text: 'Hello', duration_s: 3.2 })` → `{ ok: true, text: 'Hello', dur: 3.2 }`. Error case `(false, { error: 'invalid audio' })` → `{ ok: false, error: 'invalid audio' }`.
5. `play emits player status and cleans up on finish`: `mod.addListener('player', run)`; `mod.play('file:///cache/a.wav')` creates player with `{ uri }` and options `{ updateInterval: 200 }`, called `play()`; invoke the captured status listener with `{ playing: true, currentTime: 1.5, duration: 4, didJustFinish: false }` → `run` got `{ playing: true, at: 1.5, dur: 4, done: false }`; with `didJustFinish: true` → `done: true` and player `remove()` called. `mod.stop()` after a play calls `pause()` and `seekTo(0)`.
6. `recordStart asks permission and streams a wav`: permission `{ granted: false }` → `{ ok: false, denied: true }` and no stream created. `{ granted: true }` → `{ ok: true, uri }` ending `.wav`, stream constructed with `{ sampleRate: 16000, channels: 1, encoding: 'int16' }`, `start()` then `startFileRecordingAsync({ uri })` called, audio mode set with `allowsRecording: true`. Then `recordStop()` → `{ ok: true, uri }`, `stopFileRecordingAsync` + `stop` called, audio mode `allowsRecording: false`. `recordCancel()` deletes the file (`exists === false`) and returns true.
7. `share passes the wav to the share sheet`: `isAvailableAsync` true, `shareAsync(uri, { mimeType: 'audio/wav', dialogTitle: 'Share audio' })` called, returns true; `isAvailableAsync` false → returns false without calling shareAsync.
8. `settings opens app settings`: `linking.openSettings` called once, returns true.

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `node --test test/` — expected: fails because `../voice.js` does not exist.

- [ ] **Step 3: Write `voice.js`**

CommonJS (`module.exports = { voiceModule, wavSeconds }`):
- `wavSeconds(bytes)`: return 0 if `bytes.length < 44` or tags at 0/8 are not `RIFF`/`WAVE`; walk chunks from offset 12: `id = 4 chars`, `size = LE u32` at +4; on `fmt ` read `byteRate` LE u32 at chunk+16; on `data` return `byteRate > 0 ? size / byteRate : 0`; step `at += 8 + size + (size & 1)`.
- `voiceModule(deps)` closure with `const listeners = {}`, `let player = null`, `let rec = null`, `emit(event, data)` calling `listeners[event]?.(data)`, `releasePlayer()` removing via `player.remove()` in try/catch and clearing `player`.
- `generate(url, payload, name)`: POST JSON (`body: payload`); if `!res.ok` return `{ ok: false, error: await errorText(res) }` where `errorText` = `(await res.json().catch(() => ({}))).error || ''`; else read `new Uint8Array(await res.arrayBuffer())`, `const file = new deps.File(deps.Paths.cache, name); await file.write(bytes); return { ok: true, uri: file.uri, dur: wavSeconds(bytes) }`.
- `transcribe(url, uri)`: `const bytes = await new deps.File(uri).bytes()`; POST with `Content-Type: application/octet-stream`; parse JSON; if `!res.ok` `{ ok: false, error: data.error || '' }`; else `{ ok: true, text: data.text || '', dur: Number(data.duration_s) || 0 }`.
- `play(uri)`: `const A = deps.audio()`; `releasePlayer()`; call `A.setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false })` with `.catch(() => {})`; `player = A.createAudioPlayer({ uri }, { updateInterval: 200 })`; `player.addListener('playbackStatusUpdate', st => { const done = !!st.didJustFinish; emit('player', { playing: !!st.playing, at: Number(st.currentTime) || 0, dur: Number(st.duration) || 0, done }); if (done) releasePlayer() })`; `player.play()`; return true.
- `stop()`: if player, `try { player.pause() } catch {}` and `Promise.resolve(player.seekTo(0)).catch(() => {})`; return true. Never emits.
- `share(uri, mime)`: `const S = deps.sharing()`; `if (!(await S.isAvailableAsync())) return false`; `await S.shareAsync(uri, { mimeType: mime, dialogTitle: 'Share audio' })`; return true.
- `recordStart()`: `const A = deps.audio()`; `const perm = await A.requestRecordingPermissionsAsync()`; if `!perm.granted` return `{ ok: false, denied: true }`; `await A.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })`; `const file = new deps.File(deps.Paths.cache, 'rec-' + Date.now() + '.wav')`; `const stream = new A.AudioModule.AudioStream({ sampleRate: 16000, channels: 1, encoding: 'int16' })`; `await stream.start()`; `await stream.startFileRecordingAsync({ uri: file.uri })`; `rec = { stream, uri: file.uri }`; return `{ ok: true, uri: file.uri }`.
- `recordStop()`: if `!rec` return `{ ok: false }`; take `{ stream, uri }`, clear `rec`; `try { await stream.stopFileRecordingAsync() } catch {}`, `try { stream.stop() } catch {}`, `try { stream.release() } catch {}`; `await deps.audio().setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch?.(...)` wrapped in try/catch; return `{ ok: true, uri }`.
- `recordCancel()`: same stop/release without returning the uri, then `try { const f = new deps.File(uri); if (f.exists) f.delete() } catch {}`; return true.
- `settings()`: `deps.linking().openSettings(); return true`.
- `addListener(event, run)`: `listeners[event] = run; return { remove() { if (listeners[event] === run) delete listeners[event] } }`.

- [ ] **Step 4: Write `index.js`**

```js
import { services } from 'blood-native'
import 'blood-native/entry'

const { voiceModule } = require('./voice.js')

let made
function voice() {
  if (typeof require !== 'function') throw new Error('The browser preview has no audio.')
  made ??= voiceModule({
    fetch: (...args) => fetch(...args),
    File: require('expo-file-system').File,
    Paths: require('expo-file-system').Paths,
    audio: () => require('expo-audio'),
    sharing: () => require('expo-sharing'),
    linking: () => require('react-native').Linking,
  })
  return made
}

services.add('voice', {
  generate: (url, payload, name) => voice().generate(url, payload, name),
  transcribe: (url, uri) => voice().transcribe(url, uri),
  play: (uri) => voice().play(uri),
  stop: () => voice().stop(),
  share: (uri, mime) => voice().share(uri, mime),
  recordStart: () => voice().recordStart(),
  recordStop: () => voice().recordStop(),
  recordCancel: () => voice().recordCancel(),
  settings: () => voice().settings(),
  addListener: (event, run) => voice().addListener(event, run),
})
```

- [ ] **Step 5: Update `package.json`**

`"main": "index.js"` and `"test": "blood-native test && node --test test/"`.

- [ ] **Step 6: Run the tests**

Run: `npm test` — expected: 2 Blood tests pass, 8 Node tests pass.

- [ ] **Step 7: Commit**

```sh
git add voice.js index.js test/voice.test.cjs package.json
git commit -m "add voice JS service with node tests and wire it as app entry"
```

---

### Task 3: Theme, icons, data model and tab shell

**Files:**
- Create: `src/theme.blood`, `src/icons.blood`, `src/studio.blood` (stub), `src/transcribe.blood` (stub)
- Rewrite: `src/main.blood`, `src/main_tests.blood`
- Create: `assets/speak.png`, `assets/speak@2x.png`, `assets/speak@3x.png`, `assets/sing.png`, `assets/sing@2x.png`, `assets/sing@3x.png`, `assets/transcribe.png`, `assets/transcribe@2x.png`, `assets/transcribe@3x.png`

**Interfaces:**
- Produces (used by every later task):
  - `src/theme.blood`: `@derive(Copy, Eq) pub struct Look` with fields `paper, card, card_high, ink, soft, line, outline, primary, on_primary, primary_container, on_primary_container, error, on_error, error_container, on_error_container, success, inverse, inverse_ink, inverse_primary` (all `native.Color`), and `pub fn Look.of(dark: bool) -> Look`.
  - `src/icons.blood`: `@derive(Copy, Eq) pub enum Glyph { Play, Pause, Share, More, Trash, Copy, Refresh, Check, Close, Stop, Alert, Keyboard, Mic, Speaker, Music }` and `pub fn icon(mut v: native.View<Msg>, key: str, g: Glyph, color: native.Color, size: f32)`.
  - `src/main.blood`: constants `TTS_URL`, `SING_URL`, `STT_URL`, `MIME_WAV`, `REACH`, `SPEAK_LIMIT: u32 = 2000`, `SING_LIMIT: u32 = 1000`, `TUNES: [str; 6]`, `SING_VOICES: [str; 3]`; enums `Tab { Speak, Sing, Transcribe }`, `Lang { English, Spanish }`, `Phase { Idle, Ask, Starting, Recording, Stopping, Processing, Result, Failed, Manual }` (all `@derive(Copy, Eq, std.Json)`); structs `Clip { id: u64 = 0, text: str = "", voice: str = "", tune: str = "", lang: Lang = .English, dur: f32 = 0.0, uri: str = "" }`, `Studio { text: str = "", voice: str = "", tune: str = "joyful", busy: bool = false, error: str = "", result: Clip = Clip {}, recent: Vec<Clip> = [] }`, `Voice { phase: Phase = .Idle, elapsed: u64 = 0, allowed: bool = false, denied: bool = false, error: str = "", recording: str = "", result: Clip = Clip {}, recent: Vec<Clip> = [], manual: str = "" }`, `Snapshot { ok: bool = false, tab: Tab = .Speak, was_result: bool = false, clip: Clip = Clip {} }`, `Generated { ok: bool = false, uri: str = "", dur: f32 = 0.0, error: str = "" }`, `Heard { ok: bool = false, text: str = "", dur: f32 = 0.0, error: str = "" }`, `Started { ok: bool = false, uri: str = "", denied: bool = false, error: str = "" }`, `Playing { playing: bool = false, at: f32 = 0.0, dur: f32 = 0.0, done: bool = false }` — all the structs `@derive(Eq, std.Json)` with those defaults.
  - `State { tab: Tab = .Speak, lang: Lang = .English, speak: Studio = Studio { voice: "eve" }, sing: Studio = Studio { voice: "chimera_female" }, transcribe: Voice = Voice {}, playing: u64 = 0, play_at: f32 = 0.0, play_dur: f32 = 0.0, menu: u64 = 0, seq: u64 = 0, toast: str = "", toast_note: str = "", toast_seq: u64 = 0, snap: Snapshot = Snapshot {} }` with `@derive(Eq, std.Json)`. If `Studio { voice: "eve" }` as a field default is rejected, give `Studio` a default voice of `""` and set the defaults through a `State::new`-free path: `speak: Studio = Studio { text: "", voice: "eve", tune: "joyful", busy: false, error: "", result: Clip {}, recent: [] }` — the literal must compile either way.
  - `@derive(Eq) pub enum Msg` with exactly these variants: `Show(Tab)`, `Lang(Lang)`, `Text(Tab, str)`, `Voice(Tab, str)`, `Tune(str)`, `Go(Tab)`, `Done(Tab, bool, str)`, `Open(Tab, u64)`, `Play(Tab, u64)`, `StopPlay`, `Player(str)`, `Menu(u64)`, `Share(Tab, u64)`, `Delete(Tab, u64)`, `Undo`, `ToastEnd(u64)`, `Mic`, `Allow`, `AskNo`, `RecStarted(bool, str)`, `Tick`, `StopRec`, `RecStopped(bool, str)`, `TransDone(bool, str)`, `CancelRec`, `KeepRec`, `DiscardRec`, `Retry`, `TypeInstead`, `ManualText(str)`, `ManualSave`, `ManualCancel`, `Copy(u64)`, `Regenerate`, `TransEdit(str)`, `OpenSettings`.
  - `pub fn voices(lang: Lang) -> Vec<str>` (english: `eponine, eve, jane, mary, itskxtlyn`; spanish: `candela, borja`).
  - `src/studio.blood`: `pub fn studio_page(s: State, tab: Tab, mut v: native.View<Msg>, look: Look)` — page skeleton with `page` col, `scroll` scroll, `body` col, `head` header (title + `lang` row).
  - `src/transcribe.blood`: `pub fn transcribe_page(s: State, mut v: native.View<Msg>, look: Look)` — page skeleton with `page`, `scroll`, `body`, `head` (title only).
- `on` gets `Show` and `Lang` arms and a temporary `_ => {}` catch-all (later tasks replace variants in it; Task 7 removes the catch-all).

- [ ] **Step 1: Write `src/theme.blood`**

`Look.of(dark)` returns the DESIGN.md indigo palette: light `paper 0xFDFBFF, card 0xF1EFF7, card_high 0xE9E7F0, ink 0x1B1B21, soft 0x46464F, line 0xC7C5D0, outline 0x767680, primary 0x4F46E5, on_primary 0xFFFFFF, primary_container 0xE0E0FF, on_primary_container 0x1B1464, error 0xB3261E, on_error 0xFFFFFF, error_container 0xF9DEDC, on_error_container 0x410E0B, success 0x1E7B34, inverse 0x303036, inverse_ink 0xF1EFF7, inverse_primary 0xC0C1FF`; dark `paper 0x131318, card 0x1F1F25, card_high 0x2A2A31, ink 0xE4E1E9, soft 0xC7C5D0, line 0x46464F, outline 0x91909A, primary 0xC0C1FF, on_primary 0x2A249B, primary_container 0x433CA6, on_primary_container 0xE0E0FF, error 0xF2B8B5, on_error 0x601410, error_container 0x8C1D18, on_error_container 0xF9DEDC, success 0x7DDA94, inverse 0xE4E1E9, inverse_ink 0x303036, inverse_primary 0x4F46E5`.

- [ ] **Step 2: Write `src/icons.blood`**

`icon` calls `v.svg(key, native.Svg { width: size, height: size, vb_width: 24.0, vb_height: 24.0, color }, native.Style {}, { v => match g { ... } })` with `let stroke = native.Shape { fill: .None, stroke: .Current, stroke_width: 1.75, stroke_cap: .Round, stroke_join: .Round }` and `let solid = native.Shape { fill: .Current }`. Path data is the `PATHS` table in `voice-lab/prototype.html` (lines with `speaker`, `music`, `mic`, `play`, `pause`, `share`, `more`, `x`, `trash`, `copy`, `refresh`, `check`, `stop`, `alert`, `keyboard`). Map them: Play → path `M8 5.5v13l11-6.5z` fill solid; Pause → `v.rect` (7,5.5,3.5,13,1,1) and (13.5,5.5,3.5,13,1,1) solid; More → `v.circle` r 1.7 at (12,5),(12,12),(12,19) solid; Stop → `v.rect` (6,6,12,12,2,2) solid; Share → three stroke circles (18,5,2.5),(6,12,2.5),(18,19,2.5) + stroke path `M8.2 10.8l7.6-4.6M8.2 13.2l7.6 4.6`; Trash → stroke `M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5.5M14 11v5.5`; Copy → stroke rect (9,9,11,11,2,2) + stroke `M5 15V6a2 2 0 0 1 2-2h9`; Refresh → stroke `M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5`; Check → stroke `M5 12.5l4.5 4.5L19 7`; Close → stroke `M6 6l12 12M18 6L6 18`; Alert → stroke circle (12,12,9) + stroke `M12 7.5V13` + solid circle (12,16.6,0.7); Keyboard → stroke rect (3,6,18,12,2,2) + stroke `M7 10h.01M11 10h.01M15 10h.01M7 14h10`; Mic → stroke rect (9,3,6,11,3,3) + stroke `M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7`; Speaker → stroke `M4 9.5v5h3.5l4.5 4v-13l-4.5 4H4zM15.5 8.8a4.5 4.5 0 0 1 0 6.4M18.2 6.2a8 8 0 0 1 0 11.6`; Music → stroke `M9 18V5l11-2v13` + stroke circles (6.5,18,2.5),(17.5,16,2.5). Give each path/rect/circle a distinct key inside the svg (`p1`, `p2`, ...). Note `v.rect(key, x, y, width, height, rx, ry, shape)` and `v.circle(key, cx, cy, r, shape)`; stroke width applies to stroke shapes only.

- [ ] **Step 3: Tab icon PNGs**

Write `speak.svg`, `sing.svg`, `transcribe.svg` to `/tmp/opencode/icons/` as 24×24 SVGs (black `#000` strokes/fills, `fill="none" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"`) using the Speaker, Music and Mic path data above. Then:
```sh
for n in speak sing transcribe; do
  rsvg-convert -w 24 -h 24 -o assets/$n.png /tmp/opencode/icons/$n.svg
  rsvg-convert -w 48 -h 48 -o assets/$n@2x.png /tmp/opencode/icons/$n.svg
  rsvg-convert -w 72 -h 72 -o assets/$n@3x.png /tmp/opencode/icons/$n.svg
done
file assets/speak*.png assets/sing*.png assets/transcribe*.png
```
Expected: 24×24, 48×48, 72×72 RGBA for each name (do not commit `/tmp` files; the PNGs go in `assets/`).

- [ ] **Step 4: Write `src/main.blood`**

Constants, enums, structs, `State`, `Msg`, `voices(lang)`, `on` (with `Show` and `Lang` arms and `_ => {}`), and `draw`:
```blood
pub fn draw(s: State, mut v: native.View<Msg>) {
    let look = Look.of(v.env.dark)
    v.tabs("tabs", native.Tabs { tint: look.primary, bar: look.card }) { v =>
        v.tab("speak", native.Tab { title: "Speak", symbol: "speaker.wave.2.fill", icon: "speak.png" }, s.tab is .Speak, .Show(.Speak)) { v => studio_page(s, .Speak, mut v, look) }
        v.tab("sing", native.Tab { title: "Sing", symbol: "music.mic", icon: "sing.png" }, s.tab is .Sing, .Show(.Sing)) { v => studio_page(s, .Sing, mut v, look) }
        v.tab("transcribe", native.Tab { title: "Transcribe", symbol: "mic.fill", icon: "transcribe.png" }, s.tab is .Transcribe, .Show(.Transcribe)) { v => transcribe_page(s, mut v, look) }
    }
}
```
`Show` arm: if the tab changes and `s.playing != 0`, clear `playing`/`play_at` and `cmds.call("voice", "stop", "[]")`; set `s.tab = tab; s.menu = 0`. `Lang` arm: set `s.lang = lang`; if `!voices(lang).contains(s.speak.voice)` set `s.speak.voice` to the first name of `voices(lang)` (english → `eponine`, spanish → `candela`).

- [ ] **Step 5: Write the stub screens**

`src/studio.blood` (`studio_page`): `v.col("page", native.Style { flex: 1.0, background: look.paper })` → `v.scroll("scroll", native.Style { flex: 1.0, padding_x: 16.0, padding_top: v.env.top + 8.0, padding_bottom: v.env.bottom + 24.0 })` → `v.col("body", native.Style { gap: 16.0 })` with:
- `head` row (`justify: .Between`, `align: .Center`): `v.text("title", if tab is .Sing { "Sing" } else { "Speak" }, native.Style { font_size: 22.0, line_height: 28.0, weight: .Medium, color: look.ink })` and row `lang` (`padding: 3.0, radius: 10.0, gap: 2.0, background: look.card_high`) with two `v.button`s: key `en` label `EN` msg `.Lang(.English)`, key `es` label `ES` msg `.Lang(.Spanish)`; button style: `height: 36.0, padding_x: 12.0, radius: 8.0, font_size: 14.0, weight: .Medium`, selected (`s.lang is .English` / `.Spanish`): `background: look.primary_container, color: look.on_primary_container`; unselected: `background: look.card_high, color: look.soft`.
- placeholder `v.text("stub", "…", native.Style { color: look.soft })`.

`src/transcribe.blood` (`transcribe_page`): same `page`/`scroll`/`body` skeleton; `head` row with only `v.text("title", "Transcribe", <same title style>)`; placeholder `v.text("stub", "…", ...)`.

- [ ] **Step 6: Rewrite `src/main_tests.blood`**

```blood
namespace app

test "the app opens on Speak with three tabs" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    assert t.app.state.tab is .Speak
    assert t.text("tabs/speak/page/scroll/body/head/title") == "Speak"
    t.open_tab("tabs/sing")
    assert t.app.state.tab is .Sing
    assert t.text("tabs/sing/page/scroll/body/head/title") == "Sing"
    t.open_tab("tabs/transcribe")
    assert t.app.state.tab is .Transcribe
    assert t.text("tabs/transcribe/page/scroll/body/head/title") == "Transcribe"
}

test "the language choice fixes the voice" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    assert t.app.state.speak.voice == "eve"
    t.tap("tabs/speak/page/scroll/body/head/lang/es")
    assert t.app.state.lang is .Spanish
    assert t.app.state.speak.voice == "candela"
    t.tap("tabs/speak/page/scroll/body/head/lang/en")
    assert t.app.state.lang is .English
    assert t.app.state.speak.voice == "eponine"
}

test "dark mode changes the page colour" {
    let light = native.Test.open<State, Msg>(State {}, draw, on)
    let dark = native.Test.open_in<State, Msg>(State {}, native.Env { dark: true }, draw, on)
    assert light.prop("tabs/speak/page", "backgroundColor") != dark.prop("tabs/speak/page", "backgroundColor")
}
```

- [ ] **Step 7: Run the tests**

Run: `npm test` — expected: all Blood tests (3) pass and the 8 Node tests still pass. If any compile error names a missing style field, check `.blood-native/native/style.blood` and adjust the style construction (not the field name you invented).

- [ ] **Step 8: Commit**

```sh
git add src/theme.blood src/icons.blood src/studio.blood src/transcribe.blood src/main.blood src/main_tests.blood assets/speak*.png assets/sing*.png assets/transcribe*.png
git commit -m "add theme, icons, data model and three-tab shell"
```

---

### Task 4: Studio page — form, generate call, result card, playback

**Files:**
- Modify: `src/main.blood`, `src/studio.blood`
- Create: `src/studio_tests.blood`

**Interfaces:**
- Produces: `pub fn voice_title(name: str) -> str` (eponine→Eponine, eve→Eve, jane→Jane, mary→Mary, itskxtlyn→Itskxtlyn, candela→Candela, borja→Borja, chimera_female→Female, chimera_male→Male, chimera_child→Child, else the name), `pub fn lang_word(l: Lang) -> str` (`english`/`spanish`), `pub fn tune_title(t: str) -> str` (joyful→Joyful, somber→Somber, playful→Playful, gentle→Gentle, dreamy→Dreamy, twinkle→Twinkle), `pub fn dur_text(sec: f32) -> str` (`"0:04"`; negative → `0:00`), `pub fn studio_voices(tab: Tab, lang: Lang) -> Vec<str>`, `pub fn gen_payload(tab: Tab, st: Studio, lang: Lang) -> str`, `pub fn gen_args(tab: Tab, st: Studio, lang: Lang, seq: u64) -> str`, `pub fn Studio.clip(st: Studio, id: u64) -> Clip` (result first, then recent; `Clip {}` if missing), `pub fn Studio.complete(mut st: Studio, tab: Tab, lang: Lang, ok: bool, body: str, id: u64) -> bool`, `pub fn State.clip(s: State, tab: Tab, id: u64) -> Clip` (Speak/Sing studios; Transcribe → `s.transcribe.result/recent`).
- `on` gains arms for `Text`, `Voice`, `Tune`, `Go`, `Done`, `Play`, `StopPlay`, `Player`.
- `draw` gains (at root, outside `v.tabs`): the two `v.call`s driven by `s.speak.busy`/`s.sing.busy` and `v.listen("player", "voice", "player", "[]", { move r => .Player(r.body.clone()) })`.

- [ ] **Step 1: Write the failing tests `src/studio_tests.blood`**

```blood
namespace app

test "speak generates and shows the clip" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    t.type_text("tabs/speak/page/scroll/body/text-block/text", "Hello from the lab")
    assert t.text("tabs/speak/page/scroll/body/text-block/text-head/count") == "18 / 2000"
    t.tap("tabs/speak/page/scroll/body/go")
    assert t.app.state.speak.busy
    assert t.text("tabs/speak/page/scroll/body/go") == "Generating…"
    assert t.has("tabs/speak/page/scroll/body/working")
    let args = t.called("voice", "generate")
    assert args.contains("http://192.168.1.21:5000/generate")
    assert args.contains("Hello from the lab")
    assert args.contains("speak-1.wav")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/speak-1.wav\",\"dur\":2.5}")
    assert !t.app.state.speak.busy
    assert t.app.state.speak.result.text == "Hello from the lab"
    assert t.app.state.speak.result.dur == 2.5
    assert t.has("tabs/speak/page/scroll/body/result")
    assert t.text("tabs/speak/page/scroll/body/result/say") == "Hello from the lab"
    assert t.text("tabs/speak/page/scroll/body/result/top/time") == "0:00 / 0:02"
}

test "sing uses the sing endpoint and keeps the tune" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    t.open_tab("tabs/sing")
    t.type_text("tabs/sing/page/scroll/body/text-block/text", "Twinkle twinkle little star")
    t.tap("tabs/sing/page/scroll/body/tunes-block/tunes/tune-twinkle")
    assert t.app.state.sing.tune == "twinkle"
    t.tap("tabs/sing/page/scroll/body/go")
    let args = t.called("voice", "generate")
    assert args.contains("http://192.168.1.21:5003/sing")
    assert args.contains("Twinkle twinkle little star")
    assert args.contains("chimera_female")
    assert args.contains("twinkle")
    assert t.text("tabs/sing/page/scroll/body/go") == "Singing…"
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/sing-1.wav\",\"dur\":9.0}")
    assert t.app.state.sing.result.tune == "twinkle"
    assert t.text("tabs/sing/page/scroll/body/result/meta") == "Female · English · Twinkle"
}

test "a failed generate shows why and keeps the text" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    t.type_text("tabs/speak/page/scroll/body/text-block/text", "Hi")
    t.tap("tabs/speak/page/scroll/body/go")
    t.reply("voice", 200, "{\"ok\":false,\"error\":\"text too long (max 2000 characters)\"}")
    assert t.app.state.speak.text == "Hi"
    assert !t.app.state.speak.busy
    assert t.has("tabs/speak/page/scroll/body/failed")
    assert t.text("tabs/speak/page/scroll/body/failed/error-text/why") == "text too long (max 2000 characters)"
    assert t.text("tabs/speak/page/scroll/body/go") == "Generate"
    t.tap("tabs/speak/page/scroll/body/failed/error-actions/retry")
    assert t.app.state.speak.busy
}

test "an unreachable service shows the reach message" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    t.type_text("tabs/speak/page/scroll/body/text-block/text", "Hi")
    t.tap("tabs/speak/page/scroll/body/go")
    t.reply("voice", 500, "")
    assert t.text("tabs/speak/page/scroll/body/failed/error-text/why") == "Couldn't reach Voice Lab at 192.168.1.21. Check you're on the home Wi-Fi."
}

test "blank text and double taps do not start a call" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    t.tap("tabs/speak/page/scroll/body/go")
    assert !t.app.state.speak.busy
    t.type_text("tabs/speak/page/scroll/body/text-block/text", "   ")
    t.tap("tabs/speak/page/scroll/body/go")
    assert !t.app.state.speak.busy
}

test "a generate reply lands after switching tabs" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    t.type_text("tabs/speak/page/scroll/body/text-block/text", "Background")
    t.tap("tabs/speak/page/scroll/body/go")
    t.open_tab("tabs/sing")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/speak-1.wav\",\"dur\":1.0}")
    assert !t.app.state.speak.busy
    assert t.app.state.speak.result.text == "Background"
    t.open_tab("tabs/speak")
    assert t.has("tabs/speak/page/scroll/body/result")
}

test "play asks the service and follows the player status" {
    let clip = Clip { id: 7, text: "Hi there", voice: "eve", lang: .English, dur: 4.0, uri: "file:///cache/speak-1.wav" }
    let t = native.Test.open<State, Msg>(State { speak: Studio { voice: "eve", result: clip } }, draw, on)
    t.tap("tabs/speak/page/scroll/body/result/top/play")
    assert t.app.state.playing == 7
    assert t.called("voice", "play").contains("file:///cache/speak-1.wav")
    t.emit("voice", "player", "{\"playing\":true,\"at\":1.0,\"dur\":4.0,\"done\":false}")
    assert t.app.state.play_at == 1.0
    assert t.text("tabs/speak/page/scroll/body/result/top/time") == "0:01 / 0:04"
    t.emit("voice", "player", "{\"playing\":false,\"at\":4.0,\"dur\":4.0,\"done\":true}")
    assert t.app.state.playing == 0
    t.tap("tabs/speak/page/scroll/body/result/top/play")
    assert t.app.state.playing == 7
    t.tap("tabs/speak/page/scroll/body/result/top/play")
    assert t.app.state.playing == 0
    assert t.called("voice", "stop") == "[]"
}
```

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `npm test` — expected: compile errors or failing assertions on missing `Go`/`result` paths.

- [ ] **Step 3: Add helpers and `on` arms in `src/main.blood`**

- `gen_payload(tab, st, lang)`: Speak → `{"text":<quoted st.text.trim()>,"voice":<quoted st.voice>,"language":<quoted lang_word(lang)>}`; Sing → `{"lyrics":<quoted st.text.trim()>,"voice":...,"language":...,"tune":<quoted st.tune>}` (use `native.quoted`).
- `gen_args(tab, st, lang, seq)` → `"[url,payload,name]"` with `native.quoted` on each: url `TTS_URL`/`SING_URL`; name `speak-${seq + 1}.wav` / `sing-${seq + 1}.wav`.
- `Studio.complete(mut st, tab, lang, ok, body, id) -> bool`: `st.busy = false`; `let g: Generated = if ok { std.json.decode<Generated>(body) catch { _ => Generated {} } } else { Generated {} }`; if `!g.ok` set `st.error` (`g.error` if non-empty else `REACH`) and return false; clear `st.error`; if `st.result.id != 0` move the old result into `st.recent` (push at the end — recent is stored oldest-first and drawn reversed); set `st.result = Clip { id, text: st.text.trim().clone(), voice: st.voice.clone(), tune: if tab is .Sing { st.tune.clone() } else { "" }, lang, dur: g.dur, uri: g.uri.clone() }`; return true.
- `Studio.clip(st, id)`: result if `st.result.id == id`, else the first recent entry with that id, else `Clip {}`.
- `State.clip(s, tab, id)`: `.Speak` → `s.speak.clip(id)`, `.Sing` → `s.sing.clip(id)`, `.Transcribe` → result/recent of `s.transcribe` (same rule).
- `on` arms:
  - `.Text(tab, text)` → set `s.speak.text` or `s.sing.text` (by tab).
  - `.Voice(tab, voice)` → set `s.speak.voice` / `s.sing.voice`; `cmds.haptic(.Select)`.
  - `.Tune(tune)` → `s.sing.tune = tune`; `cmds.haptic(.Select)`.
  - `.Go(tab)` → for `.Speak`: if `!s.speak.busy && s.speak.text.trim().len() > 0` set `busy = true`, `error = ""`, `cmds.haptic(.Light)`, `cmds.blur()`; same for `.Sing`.
  - `.Done(tab, ok, body)` → `let id = s.seq + 1`; `good = if tab is .Speak { s.speak.complete(tab, s.lang, ok, body, id) } else { s.sing.complete(tab, s.lang, ok, body, id) }`; if good `s.seq = id; cmds.haptic(.Success)` else `cmds.haptic(.Error)`.
  - `.Play(tab, id)` → `let clip = s.clip(tab, id)`; return if `clip.id == 0 || clip.uri.len() == 0`; if `s.playing == id` set `s.playing = 0; s.play_at = 0.0; cmds.call("voice", "stop", "[]")` and return; else `s.playing = id; s.play_at = 0.0; s.play_dur = clip.dur; cmds.call("voice", "play", "[${native.quoted(clip.uri)}]")`.
  - `.StopPlay` → if `s.playing != 0`: `s.playing = 0; s.play_at = 0.0; cmds.call("voice", "stop", "[]")`.
  - `.Player(body)` → return if `s.playing == 0`; decode `Playing` (on error return); if `p.done` set `s.playing = 0; s.play_at = 0.0` and return; if `!p.playing` return; `s.play_at = p.at`; if `p.dur > 0.0` set `s.play_dur = p.dur`.
- `draw`: inside `v.tabs` unchanged; after the tabs block add:
```blood
if s.speak.busy { v.call("speak-call", "voice", "generate", gen_args(.Speak, s.speak, s.lang, s.seq), { move r => .Done(.Speak, r.ok, r.body.clone()) }) }
if s.sing.busy { v.call("sing-call", "voice", "generate", gen_args(.Sing, s.sing, s.lang, s.seq), { move r => .Done(.Sing, r.ok, r.body.clone()) }) }
v.listen("player", "voice", "player", "[]", { move r => .Player(r.body.clone()) })
```

- [ ] **Step 4: Fill the studio page in `src/studio.blood`**

In `studio_page`, pick the studio with `let st = if tab is .Sing { s.sing } else { s.speak }` (if the compiler refuses to copy a struct field out of `s`, read `s.sing`/`s.speak` directly at each use instead). Inside the existing `body` col, after `header`, draw (all keys are siblings under `body` unless noted):
1. `v.col("text-block", native.Style { gap: 6.0 })`: row `text-head` (`justify: .Between`, `align: .Center`) with `v.text("label", if tab is .Sing { "Lyrics" } else { "Text" }, <14/20 Medium look.soft>)` and `v.text("count", "${st.text.len()} / $limit", <12/16 tabular, colour look.error when st.text.len() >= limit else look.soft>)`; then `v.field("text", st.text, native.Field { placeholder: if tab is .Sing { "Write a line or two to sing…" } else { "Write something to say…" }, multiline: true, max_length: if tab is .Sing { SING_LIMIT } else { SPEAK_LIMIT }, autocorrect: true, capitalize: .Sentences, editable: !st.busy, tint: look.primary }, <field style>, { move t => .Text(tab, move t) })`. Field style: `min_height: 104.0, padding: 12.0, radius: 12.0, border_width: 1.0, border_color: look.outline, background: look.paper, color: look.ink, font_size: 16.0, line_height: 24.0`. `limit` is `1000` for Sing, `2000` for Speak.
2. `v.col("voices-block", native.Style { gap: 8.0 })`: row `voices-head` (`justify: .Between`): `v.text("voices-label", "Voice", <14/20 Medium look.soft>)` and `v.text("engine", if tab is .Sing { "CHIMERA" } else if s.lang is .English { "Pocket" } else { "Phonon" }, <12/16 look.soft>)`; row `voices` (`wrap: true, gap: 8.0`): `for name in studio_voices(tab, s.lang)` → `v.button("voice-$name", if on { "✓ ${voice_title(name)}" } else { voice_title(name) }, if tab is .Speak { .Voice(.Speak, name) } else { .Voice(.Sing, name) }, chip_style(look, on))` where `on = st.voice == name` and `chip_style(look, on)` = `height: 44.0, padding_x: 14.0, radius: 10.0, border_width: 1.0, font_size: 14.0, weight: .Medium, press_opacity: 0.6, border_color: (on ? look.primary_container : look.outline), background: (on ? look.primary_container : look.paper), color: (on ? look.on_primary_container : look.soft)`.
3. If `tab is .Sing`: `v.col("tunes-block", native.Style { gap: 8.0 })`: `v.text("tunes-label", "Tune", <14/20 Medium look.soft>)`; row `tunes` (`wrap: true, gap: 8.0`): `for t in TUNES` → `v.button("tune-$t", if on { "✓ ${tune_title(t)}" } else { tune_title(t) }, .Tune(t), chip_style(look, on))` where `on = st.tune == t`.
4. `go` button: `let ready = st.text.trim().len() > 0 && !st.busy`; label `if st.busy { if tab is .Sing { "Singing…" } else { "Generating…" } } else if tab is .Sing { "Sing" } else { "Generate" }`; `v.button("go", label, .Go(tab), go_style(look, ready))` where ready style = `height: 48.0, radius: 24.0, background: look.primary, color: look.on_primary, font_size: 14.0, weight: .Medium, press_opacity: 0.8`, not-ready style same with `background: look.card_high, color: look.soft` (the press still exists; `Go` ignores it).
5. If `st.busy`: `v.col("working", native.Style { background: look.card, radius: 16.0, padding: 16.0, gap: 10.0 })`: row `sk-row` (`gap: 12.0, align: .Center`): `v.spinner("spin", look.primary)` + `v.col("sk-text", native.Style { flex: 1.0, gap: 4.0 })`: `v.text("working-title", if tab is .Sing { "Rendering melody and voice…" } else { "Generating audio…" }, <16/24 Medium look.ink>)`, `v.text("working-note", "The first run can take up to a minute", <12/16 look.soft>)`.
6. If `st.error.len() > 0 && !st.busy`: `v.col("failed", native.Style { background: look.error_container, radius: 16.0, padding: 16.0, gap: 10.0 })`: row `error-head` (`gap: 12.0, align: .Start`): `icon(mut v, "glyph", .Alert, look.on_error_container, 22.0)` + `v.col("error-text", native.Style { flex: 1.0, gap: 2.0 })`: `v.text("title", if tab is .Sing { "Couldn't sing that" } else { "Couldn't generate audio" }, <16/24 Medium look.on_error_container>)`, `v.text("why", st.error, <14/20 look.on_error_container>)`; row `error-actions` (`justify: .End`): `v.button("retry", "Retry", .Go(tab), <small primary: height 44.0, padding_x 18.0, radius 22.0, background look.primary, color look.on_primary, font_size 14.0, weight .Medium>)`.
7. If `st.result.id != 0 && !st.busy`: `v.col("result", native.Style { background: look.card, radius: 16.0, padding: 16.0, gap: 12.0 })` with `let clip = st.result; let playing = s.playing == clip.id`:
   - row `top` (`gap: 12.0, align: .Center`):
     - `v.col("play", <48×48 circle, background look.primary, align/justify .Center, press_opacity 0.7>)` with `v.on_press(.Play(tab, clip.id))`, `v.label(if playing { "Pause" } else { "Play" })`, `icon(mut v, "glyph", if playing { .Pause } else { .Play }, look.on_primary, 22.0)`;
     - row `wave` (`flex: 1.0, gap: 2.0, align: .Center`): `for i in 0..28`: `let n = (clip.id * 31 + i * 7919) % 23; let h = 6.0 + n.to_f32(); let lit = playing && s.play_dur > 0.0 && i.to_f32() / 28.0 < s.play_at / s.play_dur; v.space("bar-$i", native.Style { width: 3.0, height: h, radius: 1.5, background: if lit { look.primary } else { look.line } })`;
     - `v.text("time", "${dur_text(if playing { s.play_at } else { 0.0 })} / ${dur_text(clip.dur)}", <12/16 tabular look.soft>)`.
   - `v.lines("say", clip.text, 2, native.Style { font_size: 14.0, line_height: 20.0, weight: .Medium, color: look.ink })`.
   - `v.text("meta", meta_text, <12/16 look.soft>)` where meta is `"${voice_title(clip.voice)} · ${lang_word(clip.lang)}"` plus `" · ${tune_title(clip.tune)}"` when `clip.tune.len() > 0`.

- [ ] **Step 5: Run the tests**

Run: `npm test` — expected: all tests pass (Task 3 tests plus the new studio tests plus 8 Node tests). If `t.called("voice","generate")` assertions fail on the payload, check `gen_args` quotes the payload as one JSON string argument.

- [ ] **Step 6: Commit**

```sh
git add src/main.blood src/studio.blood src/studio_tests.blood
git commit -m "add studio form, generate call, result card and playback status"
```

---

### Task 5: Recent list, actions, share, delete, undo, toast

**Files:**
- Modify: `src/main.blood`, `src/studio.blood`
- Modify (append tests): `src/studio_tests.blood`

**Interfaces:**
- Produces: `pub fn Studio.open(mut st: Studio, id: u64)` (no-op if missing or already result; else the old result is pushed onto recent and the clip removed from recent becomes the result), `pub fn Studio.drop(mut st: Studio, id: u64)` (if result: promote the last recent entry via `pop` or leave `Clip {}`; else `recent.retain`), `pub fn Studio.restore(mut st: Studio, clip: Clip, was_result: bool)`, `pub fn Voice.clip(v: Voice, id: u64) -> Clip`, `pub fn Voice.open(mut v: Voice, id: u64)` (same reorder + `phase = .Result`), `pub fn Voice.drop(mut v: Voice, id: u64)` (if result: promote last recent or `Clip {}` and `phase = .Idle` when the result becomes empty; else retain), `pub fn Voice.restore(mut v: Voice, clip: Clip, was_result: bool)` (was_result → push current result to recent if non-empty, set result = clip, `phase = .Result`; else push clip to recent), `pub fn State.say(mut s: State, title: str, note: str)` (sets `toast`, `toast_note`, increments `toast_seq`, clears `s.snap = Snapshot {}` — `.Delete` sets `s.snap` after calling `say`), `pub fn State.is_result(s: State, tab: Tab, id: u64) -> bool`, `pub fn toast_view(s: State, mut v: native.View<Msg>, look: Look)` in `studio.blood`.
- `on` gains `Open`, `Menu`, `Share`, `Delete`, `Undo`, `ToastEnd`; `Done` success also clears `s.snap` and says `Clip ready`.
- `draw` root gains `if s.toast.len() > 0 { v.after("toast-${s.toast_seq}", 4000.0, .ToastEnd(s.toast_seq)) }`; `studio_page` draws `toast_view` inside the `page` col after the scroll and the recent section at the bottom of `body`.

- [ ] **Step 1: Write the failing tests (append to `src/studio_tests.blood`)**

```blood
test "a new clip moves the old result into recent" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    t.type_text("tabs/speak/page/scroll/body/text-block/text", "One")
    t.tap("tabs/speak/page/scroll/body/go")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/speak-1.wav\",\"dur\":1.0}")
    t.tap("tabs/speak/page/scroll/body/go")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/speak-2.wav\",\"dur\":2.0}")
    assert t.app.state.speak.result.id == 2
    assert t.app.state.speak.recent.len() == 1
    assert t.app.state.speak.recent[0].id == 1
    assert t.has("tabs/speak/page/scroll/body/recent/row-1")
    assert t.text("tabs/speak/page/toast/toast-text/toast-title") == "Clip ready"
}

test "opening a recent clip makes it the result" {
    let one = Clip { id: 1, text: "First", voice: "eve", lang: .English, dur: 1.0, uri: "file:///cache/a.wav" }
    let two = Clip { id: 2, text: "Second", voice: "eve", lang: .English, dur: 2.0, uri: "file:///cache/b.wav" }
    let t = native.Test.open<State, Msg>(State { speak: Studio { voice: "eve", result: two, recent: [one] } }, draw, on)
    t.tap("tabs/speak/page/scroll/body/recent/row-1/line/open-1")
    assert t.app.state.speak.result.id == 1
    assert t.app.state.speak.recent[0].id == 2
}

test "delete offers undo and undo restores" {
    let one = Clip { id: 1, text: "First", voice: "eve", lang: .English, dur: 1.0, uri: "file:///cache/a.wav" }
    let t = native.Test.open<State, Msg>(State { speak: Studio { voice: "eve", result: one } }, draw, on)
    t.tap("tabs/speak/page/scroll/body/result/actions/more")
    assert t.has("tabs/speak/page/scroll/body/result/more-actions/delete")
    t.tap("tabs/speak/page/scroll/body/result/more-actions/delete")
    assert t.app.state.speak.result.id == 0
    assert t.app.state.snap.ok
    assert t.text("tabs/speak/page/toast/toast-text/toast-title") == "Clip deleted"
    assert t.has("tabs/speak/page/toast/undo")
    t.tap("tabs/speak/page/toast/undo")
    assert t.app.state.speak.result.id == 1
    assert !t.app.state.snap.ok
    assert !t.has("tabs/speak/page/toast")
}

test "deleting a recent clip can be undone" {
    let one = Clip { id: 1, text: "First", voice: "eve", lang: .English, dur: 1.0, uri: "file:///cache/a.wav" }
    let t = native.Test.open<State, Msg>(State { speak: Studio { voice: "eve", recent: [one] } }, draw, on)
    t.tap("tabs/speak/page/scroll/body/recent/row-1/line/more-1")
    t.tap("tabs/speak/page/scroll/body/recent/row-1/actions/delete-1")
    assert t.app.state.speak.recent.len() == 0
    t.tap("tabs/speak/page/toast/undo")
    assert t.app.state.speak.recent.len() == 1
    assert t.app.state.speak.recent[0].id == 1
}

test "the undo snapshot expires with the toast" {
    let one = Clip { id: 1, text: "First", voice: "eve", lang: .English, dur: 1.0, uri: "file:///cache/a.wav" }
    let t = native.Test.open<State, Msg>(State { speak: Studio { voice: "eve", result: one } }, draw, on)
    t.tap("tabs/speak/page/scroll/body/result/actions/more")
    t.tap("tabs/speak/page/scroll/body/result/more-actions/delete")
    t.wait(4100.0)
    assert !t.app.state.snap.ok
    assert !t.has("tabs/speak/page/toast")
}

test "a delete while playing stops the audio" {
    let clip = Clip { id: 3, text: "Song", voice: "chimera_female", lang: .English, tune: "joyful", dur: 3.0, uri: "file:///cache/c.wav" }
    let t = native.Test.open<State, Msg>(State { tab: .Sing, sing: Studio { voice: "chimera_female", result: clip } }, draw, on)
    t.tap("tabs/sing/page/scroll/body/result/top/play")
    assert t.app.state.playing == 3
    t.tap("tabs/sing/page/scroll/body/result/actions/more")
    t.tap("tabs/sing/page/scroll/body/result/more-actions/delete")
    assert t.app.state.playing == 0
    assert t.called("voice", "stop") == "[]"
}

test "share sends the clip to the share sheet" {
    let one = Clip { id: 1, text: "First", voice: "eve", lang: .English, dur: 1.0, uri: "file:///cache/a.wav" }
    let t = native.Test.open<State, Msg>(State { speak: Studio { voice: "eve", result: one } }, draw, on)
    t.tap("tabs/speak/page/scroll/body/result/actions/share")
    assert t.called("voice", "share").contains("file:///cache/a.wav")
    assert t.called("voice", "share").contains("audio/wav")
}

test "switching tabs stops playback" {
    let one = Clip { id: 1, text: "First", voice: "eve", lang: .English, dur: 4.0, uri: "file:///cache/a.wav" }
    let t = native.Test.open<State, Msg>(State { speak: Studio { voice: "eve", result: one } }, draw, on)
    t.tap("tabs/speak/page/scroll/body/result/top/play")
    assert t.app.state.playing == 1
    t.open_tab("tabs/sing")
    assert t.app.state.playing == 0
    assert t.called("voice", "stop") == "[]"
}
```

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `npm test` — expected: failures on missing `recent`, actions and toast paths.

- [ ] **Step 3: Add the State helpers and `on` arms in `src/main.blood`**

- Implement `Studio.open`, `Studio.drop`, `Studio.restore`, `Voice.clip`, `Voice.open`, `Voice.drop`, `Voice.restore`, `State.say`, `State.is_result` exactly as in the Interfaces block. `Vec.pop()` yields a value with `catch { _ => Clip {} }` (see `.blood-native/native/view.blood:221` for the pattern). If the compiler rejects reading a struct field out of `s` (move), take the value with `std.mem.take(mut s.snap)` (used in `runtime.blood`) and use the local copy.
- `on` arms:
  - `.Open(tab, id)` → `s.speak.open(id)` / `s.sing.open(id)` / `s.transcribe.open(id)`; `s.menu = 0`.
  - `.Menu(id)` → `s.menu = if s.menu == id { 0 } else { id }`.
  - `.Share(tab, id)` → `let clip = s.clip(tab, id)`; return if `clip.id == 0`; if `tab is .Transcribe` `cmds.share(clip.text)` else `cmds.call("voice", "share", "[${native.quoted(clip.uri)},${native.quoted(MIME_WAV)}]")`; `s.menu = 0`.
  - `.Delete(tab, id)` → `let clip = s.clip(tab, id)`; return if `clip.id == 0`; `let was = s.is_result(tab, id)`; drop from the right Studio/Voice; if `s.playing == id` set `playing = 0`, `play_at = 0.0` and `cmds.call("voice", "stop", "[]")`; `s.menu = 0`; `s.say(if tab is .Transcribe { "Transcript deleted" } else { "Clip deleted" }, "Removed from Recent")`; `s.snap = Snapshot { ok: true, tab, was_result: was, clip }`; `cmds.haptic(.Light)`.
  - `.Undo` → return if `!s.snap.ok`; take `let snap = std.mem.take(mut s.snap)`; restore into the tab's Studio/Voice with `snap.clip`, `snap.was_result`; `s.snap = Snapshot {}`; `s.toast = ""`; `s.toast_note = ""`.
  - `.ToastEnd(seq)` → if `seq == s.toast_seq` set `s.toast = ""`, `s.toast_note = ""`, `s.snap = Snapshot {}`.
  - `.Done(tab, ok, body)` success branch adds: `s.snap = Snapshot {}`, and after updating `s.seq`: `s.say("Clip ready", "…")` with note `"${voice_title(result.voice)} · ${dur_text(result.dur)}"` of the tab that finished (Speak → `s.speak.result`, Sing → `s.sing.result`).
- `draw` root: after the `v.listen` line add `if s.toast.len() > 0 { v.after("toast-${s.toast_seq}", 4000.0, .ToastEnd(s.toast_seq)) }`.

- [ ] **Step 4: Draw the toast, recent list and result actions in `src/studio.blood`**

- `toast_view(s, mut v, look)`: if `s.toast.len() > 0`, `v.row("toast", native.Style { position: .Absolute, left: 16.0, right: 16.0, bottom: v.env.bottom + 12.0, background: look.inverse, radius: 12.0, padding_y: 10.0, padding_x: 14.0, gap: 12.0, align: .Center }, ...)`: `v.col("toast-text", native.Style { flex: 1.0, gap: 2.0 })` with `v.text("toast-title", s.toast, <14/20 Medium look.inverse_ink>)` and, when `s.toast_note.len() > 0`, `v.text("toast-note", s.toast_note, <12/16 look.inverse_ink.fade(0.8)>)`; then if `s.snap.ok`: `v.button("undo", "Undo", .Undo, native.Style { height: 40.0, padding_x: 12.0, radius: 8.0, background: look.inverse, color: look.inverse_primary, font_size: 14.0, weight: .Medium })`. Call `toast_view(s, mut v, look)` inside the `page` col after the `scroll` closes.
- `recent_section(s, tab, st, mut v, look)` (private in `studio.blood`), drawn as the last child of `body`:
  - `v.col("recent", native.Style { gap: 4.0 })`: row `recent-head` (`justify: .Between`, `align: .Center`): `v.text("recent-title", "Recent", <16/24 Medium look.ink>)`, `v.text("recent-count", "${st.recent.len()}", <12/16 look.soft>)`.
  - Empty (`st.recent.len() == 0`): `v.col("empty", native.Style { align: .Center, gap: 4.0, padding_y: 24.0, radius: 16.0, background: look.card })`: `v.text("empty-title", "Nothing yet", <16/24 Medium look.ink>)`, `v.text("empty-note", "Pick a voice and write something to hear it", <14/20 look.soft>)`.
  - Else `for k in 0..st.recent.len()` with `let c = st.recent[st.recent.len() - 1 - k]` (newest id first, i.e. reversed storage) → `v.col("row-${c.id}", native.Style { gap: 4.0, padding_y: 4.0 })`:
    - row `line` (`gap: 8.0, align: .Center`):
      - `v.col("play-${c.id}", <44×44 circle background look.card_high align/justify .Center press_opacity 0.6>)` with `v.on_press(.Play(tab, c.id))`, `v.label(if s.playing == c.id { "Pause" } else { "Play" })`, `icon(mut v, "glyph", if s.playing == c.id { .Pause } else { .Play }, look.primary, 20.0)`;
      - `v.col("open-${c.id}", native.Style { flex: 1.0, gap: 2.0, padding_y: 6.0, press_opacity: 0.6 })` with `v.on_press(.Open(tab, c.id))`, `v.lines("row-title-${c.id}", c.text, 1, <14/20 Medium look.ink>)`, `v.text("row-meta-${c.id}", meta, <12/16 look.soft>)` where meta is `"${voice_title(c.voice)} · ${dur_text(c.dur)}"` plus `" · ${tune_title(c.tune)}"` when `c.tune.len() > 0`;
      - `v.col("more-${c.id}", <44×44 circle background look.card_high align/justify .Center press_opacity 0.6>)` with `v.on_press(.Menu(c.id))`, `v.label("More actions")`, `icon(mut v, "glyph", .More, look.ink, 20.0)`.
    - If `s.menu == c.id`: row `actions` (`gap: 8.0`): `v.button("share-${c.id}", "Share", .Share(tab, c.id), <ghost: height 44.0, padding_x 12.0, radius 22.0, color look.primary, font_size 14.0, weight .Medium>)` and `v.button("delete-${c.id}", "Delete", .Delete(tab, c.id), <same with color look.error>)`.
- Result card (inside `result` col, after `meta`): row `actions` (`gap: 4.0, align: .Center`): `v.button("share", "Share", .Share(tab, clip.id), <ghost: height 44.0, padding_x 12.0, radius 22.0, color look.primary, font_size 14.0, weight .Medium>)` and `v.col("more", <44×44 circle background look.card_high align/justify .Center press_opacity 0.6>)` with `v.on_press(.Menu(clip.id))`, `v.label("More actions")`, `icon(mut v, "glyph", .More, look.ink, 20.0)`. Then, if `s.menu == clip.id`: row `more-actions` (`justify: .End`): `v.button("delete", "Delete", .Delete(tab, clip.id), <ghost color look.error>)`.
- Call `recent_section(s, tab, st, mut v, look)` as the last child of `body`.

- [ ] **Step 5: Run the tests**

Run: `npm test` — expected: all tests pass (3 shell + 7 studio from Task 4 + 8 new + 8 Node).

- [ ] **Step 6: Commit**

```sh
git add src/main.blood src/studio.blood src/studio_tests.blood
git commit -m "add recent list, clip actions, share, delete with undo and toast"
```

---

### Task 6: Transcribe — mic, permission rationale, recording, transcript

**Files:**
- Modify: `src/main.blood`, `src/transcribe.blood`
- Create: `src/transcribe_tests.blood`

**Interfaces:**
- `draw` root gains (outside `v.tabs`):
```blood
if s.transcribe.phase is .Starting { v.call("rec-start", "voice", "recordStart", "[]", { move r => .RecStarted(r.ok, r.body.clone()) }) }
if s.transcribe.phase is .Stopping { v.call("rec-stop", "voice", "recordStop", "[]", { move r => .RecStopped(r.ok, r.body.clone()) }) }
if s.transcribe.phase is .Processing { v.call("transcribe", "voice", "transcribe", "[${native.quoted(STT_URL)},${native.quoted(s.transcribe.recording)}]", { move r => .TransDone(r.ok, r.body.clone()) }) }
if s.transcribe.phase is .Recording { v.every("tick", 1000.0, .Tick) }
```
- `on` gains arms for `Mic`, `Allow`, `AskNo`, `RecStarted`, `Tick`, `StopRec`, `RecStopped`, `TransDone`, `TypeInstead`, `ManualText`, `ManualSave`, `ManualCancel`, `TransEdit`, `OpenSettings` (the `_ => {}` catch-all stays for now).
- `transcribe_page` draws the full `page`/`scroll`/`body`/`head` tree with `toast_view` and the phase content for `Idle`, `Ask`, `Starting`, `Recording`, `Stopping`, `Processing`, `Manual`, `Result` (the `result` card at this task has only `meta-row` + editable `transcript` field, no action buttons yet; `Failed` is drawn in Task 7).

- [ ] **Step 1: Write the failing tests `src/transcribe_tests.blood`**

```blood
namespace app

test "the first mic tap asks, records, stops and transcribes" {
    let t = native.Test.open<State, Msg>(State {}, draw, on)
    t.open_tab("tabs/transcribe")
    t.tap("tabs/transcribe/page/scroll/body/hero/mic")
    assert t.app.state.transcribe.phase is .Ask
    assert t.has("tabs/transcribe/page/scroll/body/rationale")
    t.tap("tabs/transcribe/page/scroll/body/rationale/ask-actions/allow")
    assert t.app.state.transcribe.phase is .Starting
    assert t.called("voice", "recordStart") == "[]"
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/rec-1.wav\"}")
    assert t.app.state.transcribe.phase is .Recording
    assert t.app.state.transcribe.allowed
    t.wait(2000.0)
    assert t.app.state.transcribe.elapsed == 2
    assert t.text("tabs/transcribe/page/scroll/body/rec/timer") == "0:02"
    t.tap("tabs/transcribe/page/scroll/body/rec/rec-actions/stop-rec")
    assert t.app.state.transcribe.phase is .Stopping
    assert t.called("voice", "recordStop") == "[]"
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/rec-1.wav\"}")
    assert t.app.state.transcribe.phase is .Processing
    let args = t.called("voice", "transcribe")
    assert args.contains("http://192.168.1.21:5002/transcribe")
    assert args.contains("file:///cache/rec-1.wav")
    t.reply("voice", 200, "{\"ok\":true,\"text\":\"Hello there\",\"dur\":2.0}")
    assert t.app.state.transcribe.phase is .Result
    assert t.app.state.transcribe.result.text == "Hello there"
    assert t.text("tabs/transcribe/page/scroll/body/result/transcript") == "Hello there"
    assert t.text("tabs/transcribe/page/scroll/body/result/meta-row/meta") == "0:02 audio"
}

test "the rationale can be cancelled" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/hero/mic")
    assert t.app.state.transcribe.phase is .Ask
    t.tap("tabs/transcribe/page/scroll/body/rationale/ask-actions/ask-no")
    assert t.app.state.transcribe.phase is .Idle
}

test "a transcript can be edited" {
    let clip = Clip { id: 5, text: "Old words", dur: 3.0, uri: "file:///cache/rec-1.wav" }
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { phase: .Result, result: clip } }, draw, on)
    t.type_text("tabs/transcribe/page/scroll/body/result/transcript", "New words")
    assert t.app.state.transcribe.result.text == "New words"
}

test "type instead saves a typed transcript" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/hero/type-instead")
    assert t.app.state.transcribe.phase is .Manual
    t.type_text("tabs/transcribe/page/scroll/body/manual-card/manual", "Call the dentist")
    t.tap("tabs/transcribe/page/scroll/body/manual-card/manual-actions/manual-save")
    assert t.app.state.transcribe.phase is .Result
    assert t.app.state.transcribe.result.text == "Call the dentist"
    assert t.app.state.transcribe.result.dur == 0.0
    assert t.text("tabs/transcribe/page/scroll/body/result/meta-row/meta") == "Typed"
}

test "a blank manual save is ignored" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { phase: .Manual, manual: "   " } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/manual-card/manual-actions/manual-save")
    assert t.app.state.transcribe.phase is .Manual
}

test "denied permission shows the settings card" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { allowed: true } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/hero/mic")
    assert t.app.state.transcribe.phase is .Starting
    t.reply("voice", 200, "{\"ok\":false,\"denied\":true}")
    assert t.app.state.transcribe.phase is .Idle
    assert t.app.state.transcribe.denied
    assert t.has("tabs/transcribe/page/scroll/body/denied")
    t.tap("tabs/transcribe/page/scroll/body/denied/denied-actions/settings")
    assert t.called("voice", "settings") == "[]"
}

test "a second recording skips the rationale" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { allowed: true } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/hero/mic")
    assert t.app.state.transcribe.phase is .Starting
    assert t.called("voice", "recordStart") == "[]"
}
```

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `npm test` — expected: failures on the missing paths/phases.

- [ ] **Step 3: Add the `on` arms in `src/main.blood`**

- `.Mic`: if `s.transcribe.phase is .Idle`: `phase = if s.transcribe.allowed { .Starting } else { .Ask }`; `denied = false`; `error = ""`.
- `.Allow`: `phase = .Starting`; `denied = false`; `error = ""`.
- `.AskNo`: `phase = .Idle`.
- `.RecStarted(ok, body)`: `let st: Started = if ok { std.json.decode<Started>(body) catch { _ => Started {} } } else { Started {} }`; if `st.ok && st.uri.len() > 0` → `phase = .Recording; elapsed = 0; allowed = true; denied = false; error = ""; recording = st.uri.clone(); cmds.haptic(.Light)`; else if `st.denied` → `phase = .Idle; denied = true; allowed = false`; else → `phase = .Idle; error = if st.error.len() > 0 { st.error.clone() } else { REACH.clone() }; cmds.haptic(.Error)`.
- `.Tick`: if `phase is .Recording && elapsed < 600` → `elapsed += 1`.
- `.StopRec`: if `phase is .Recording` → `phase = .Stopping`.
- `.RecStopped(ok, body)`: decode `Started` as above; if `ok && st.ok` → if `st.uri.len() > 0` `recording = st.uri.clone()`; `phase = .Processing`; `error = ""`; else → `phase = .Failed`; `error = if st.error.len() > 0 { st.error.clone() } else { "Couldn't finish recording" }`; `cmds.haptic(.Error)`.
- `.TransDone(ok, body)`: `let h: Heard = if ok { decode } else { Heard {} }`; if `h.ok` → `let id = s.seq + 1`; if `s.transcribe.result.id != 0` move old result into `s.transcribe.recent`; `s.transcribe.result = Clip { id, text: h.text.clone(), dur: h.dur, uri: s.transcribe.recording.clone() }`; `phase = .Result`; `s.seq = id`; `cmds.haptic(.Success)`; `s.say("Transcript ready", "${dur_text(h.dur)} audio")` (say clears snap); else → `phase = .Failed`; `error = if h.error.len() > 0 { h.error.clone() } else { REACH.clone() }`; `cmds.haptic(.Error)`.
- `.TypeInstead`: `phase = .Manual; manual = ""; error = ""`.
- `.ManualText(t)`: `manual = move t`.
- `.ManualSave`: `let text = s.transcribe.manual.trim()`; return if `text.len() == 0`; `let id = s.seq + 1`; move old result to recent if non-empty; `result = Clip { id, text: text.clone(), dur: 0.0, uri: "" }`; `phase = .Result; manual = ""; s.seq = id`; `s.say("Transcript saved", "Typed by hand")`.
- `.ManualCancel`: `phase = .Idle; manual = ""`.
- `.TransEdit(t)`: if `s.transcribe.result.id != 0` → `s.transcribe.result.text = move t`.
- `.OpenSettings`: `cmds.call("voice", "settings", "[]")`.

- [ ] **Step 4: Draw the transcribe page in `src/transcribe.blood`**

Keep `page` → `scroll` → `body` → `head` (`title` "Transcribe") and call `toast_view(s, mut v, look)` inside `page` after the scroll. In `body`, branch on `s.transcribe.phase` and read fields from `s.transcribe` (if `let t = s.transcribe` is rejected as a move, use `s.transcribe.<field>` directly; style values as in `studio.blood` — card = `background: look.card, radius: 16.0, padding: 16.0, gap: 10.0`; field style = same as studio field; small primary = `height: 44.0, padding_x: 18.0, radius: 22.0, background: look.primary, color: look.on_primary, font_size: 14.0, weight: .Medium`; ghost = `height: 44.0, padding_x: 12.0, radius: 22.0, color: look.primary, font_size: 14.0, weight: .Medium`):
- `.Idle`:
  - if `t.denied`: col `denied` (card): text `title` "Microphone is off" (16/24 Medium ink), text `why` "Allow microphone access in Settings, or type what you said." (14/20 soft), row `denied-actions` (gap 8): `v.button("settings", "Open settings", .OpenSettings, small primary)`, `v.button("type-instead", "Type instead", .TypeInstead, ghost)`.
  - else col `hero` (`align: .Center, gap: 12.0, padding_y: 16.0`): col `mic` (88×88 circle, background look.primary_container, align/justify .Center, press_scale 0.97) with `v.on_press(.Mic)`, `v.label("Start recording")`, `icon(mut v, "glyph", .Mic, look.on_primary_container, 38.0)`; text `hint-title` "Tap to record" (16/24 Medium ink, center); text `hint` "Speech is transcribed on your Voice Lab server at 192.168.1.21" (14/20 soft, center); `v.button("type-instead", "Type instead", .TypeInstead, ghost)`.
- `.Ask`: col `rationale` (card): text `title` "Microphone access", text `why` "Voice Lab uses your microphone to transcribe speech. Audio goes to your server at 192.168.1.21 on your home network.", row `ask-actions` (`justify: .End, gap: 8.0`): `v.button("ask-no", "Cancel", .AskNo, ghost)`, `v.button("allow", "Continue", .Allow, small primary)`.
- `.Starting`: col `starting` (`align: .Center, gap: 12.0, padding_y: 24.0`): `v.spinner("spin", look.primary)`, text `starting-title` "Preparing recorder…" (16/24 Medium ink, center).
- `.Recording`: col `rec` (`align: .Center, gap: 12.0, padding_y: 16.0`):
  - row `rec-top` (gap 8, align .Center): `v.space("dot", native.Style { width: 10.0, height: 10.0, radius: 5.0, background: look.error })`, text `rec-word` "Recording" (14/20 Medium ink);
  - text `timer` `"${dur_text(t.elapsed.to_f32())}"` (36/44 Medium tabular ink);
  - row `levels` (`height: 56.0, align: .Center, gap: 3.0`): `for i in 0..22`: `let n = (t.elapsed + i.to_u64()) % 4; let h = 18.0 + n.to_f32() * 10.0; v.space("level-$i", native.Style { width: 4.0, height: h, radius: 2.0, background: look.primary })`;
  - row `rec-actions` (`gap: 40.0, align: .Center, padding_top: 8.0`): col `cancel-rec` (56×56 circle, background look.card_high, align/justify center, press_opacity 0.6) with `v.on_press(.CancelRec)`, `v.label("Cancel recording")`, `icon(mut v, "glyph", .Close, look.ink, 24.0)`; col `stop-rec` (72×72 circle, background look.primary, align/justify center, press_scale 0.96) with `v.on_press(.StopRec)`, `v.label("Stop and transcribe")`, `icon(mut v, "glyph", .Stop, look.on_primary, 26.0)`;
  - text `rec-hint` "Tap the square to stop and transcribe" (14/20 soft, center).
- `.Stopping`: col `finishing` (`align: .Center, gap: 12.0, padding_y: 24.0`): `v.spinner("spin", look.primary)`, text `finishing-title` "Finishing recording…" (16/24 Medium ink, center).
- `.Processing`: col `waiting` (`align: .Center, gap: 12.0, padding_y: 24.0`): `v.spinner("spin", look.primary)`, text `waiting-title` "Preparing transcript…" (16/24 Medium ink, center), text `waiting-note` "Your recording is saved on the phone" (14/20 soft, center), col `sk-card` (card, `align_self: .Stretch` if available else `width_pct: 100.0`): three `v.space("sk-0"/"sk-1"/"sk-2", native.Style { height: 12.0, radius: 6.0, background: look.card_high, width_pct: 92.0 / 74.0 / 48.0 })`.
- `.Manual`: col `manual-card` (card): text `manual-title` "Type what you said" (16/24 Medium ink); `v.field("manual", t.manual, native.Field { placeholder: "Type your transcript…", multiline: true, tint: look.primary }, <field style with min_height 96.0>, { move x => .ManualText(move x) })`; row `manual-actions` (`justify: .End, gap: 8.0`): `v.button("manual-cancel", "Cancel", .ManualCancel, ghost)`, `v.button("manual-save", "Save", .ManualSave, if manual non-blank { small primary } else { small primary with background look.card_high, color look.soft })`.
- `.Result` (if `t.result.id != 0`): col `result` (card): row `meta-row` (`justify: .Between, align: .Center`): text `label` "Transcript" (14/20 Medium soft), text `meta` (if `t.result.dur > 0.0` `"${dur_text(t.result.dur)} audio"` else `"Typed"`, 12/16 soft); `v.field("transcript", t.result.text, native.Field { multiline: true, tint: look.primary }, <field style with min_height 120.0>, { move x => .TransEdit(move x) })`.
- `.Failed`: leave absent this task (Task 7).

- [ ] **Step 5: Run the tests**

Run: `npm test` — expected: all tests pass.

- [ ] **Step 6: Commit**

```sh
git add src/main.blood src/transcribe.blood src/transcribe_tests.blood
git commit -m "add transcribe recording flow with permission rationale and transcript field"
```

---

### Task 7: Transcribe — cancel/discard, failures, actions, recent transcripts

**Files:**
- Modify: `src/main.blood`, `src/transcribe.blood`
- Modify (append tests): `src/transcribe_tests.blood`

**Interfaces:**
- `on` gains `CancelRec`, `KeepRec`, `DiscardRec`, `Retry`, `Regenerate`, `Copy`; the `_ => {}` catch-all is removed (every `Msg` variant must be matched).
- `transcribe_page` adds the `Failed` card, the result `actions` row, and `recent_section` (drawn in `.Idle` after the hero/denied card and in `.Result` after the result card).

- [ ] **Step 1: Write the failing tests (append to `src/transcribe_tests.blood`)**

```blood
test "cancel under two seconds discards at once" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { allowed: true } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/hero/mic")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/rec-1.wav\"}")
    t.tap("tabs/transcribe/page/scroll/body/rec/rec-actions/cancel-rec")
    assert t.app.state.transcribe.phase is .Idle
    assert t.called("voice", "recordCancel") == "[]"
}

test "cancel after two seconds asks before discarding" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { allowed: true } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/hero/mic")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/rec-1.wav\"}")
    t.wait(2000.0)
    t.tap("tabs/transcribe/page/scroll/body/rec/rec-actions/cancel-rec")
    assert t.app.state.transcribe.phase is .Recording
    assert t.called("alert", "ask").contains("Discard recording?")
    t.reply("alert", 0, "")
    assert t.app.state.transcribe.phase is .Recording
    t.tap("tabs/transcribe/page/scroll/body/rec/rec-actions/cancel-rec")
    t.reply("alert", 1, "")
    assert t.app.state.transcribe.phase is .Idle
    assert t.app.state.transcribe.recording == ""
    assert t.called("voice", "recordCancel") == "[]"
}

test "a failed transcription keeps the recording and retry works" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { allowed: true } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/hero/mic")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/rec-1.wav\"}")
    t.wait(1000.0)
    t.tap("tabs/transcribe/page/scroll/body/rec/rec-actions/stop-rec")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/rec-1.wav\"}")
    assert t.app.state.transcribe.phase is .Processing
    t.reply("voice", 200, "{\"ok\":false,\"error\":\"invalid audio\"}")
    assert t.app.state.transcribe.phase is .Failed
    assert t.app.state.transcribe.recording == "file:///cache/rec-1.wav"
    assert t.has("tabs/transcribe/page/scroll/body/failed")
    assert t.text("tabs/transcribe/page/scroll/body/failed/error-text/why") == "invalid audio"
    t.tap("tabs/transcribe/page/scroll/body/failed/error-actions/retry")
    assert t.app.state.transcribe.phase is .Processing
    assert t.called("voice", "transcribe").contains("file:///cache/rec-1.wav")
    t.reply("voice", 200, "{\"ok\":true,\"text\":\"Saved\",\"dur\":1.0}")
    assert t.app.state.transcribe.phase is .Result
}

test "an unreachable relay fails with the reach message" {
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { allowed: true } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/hero/mic")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/rec-1.wav\"}")
    t.tap("tabs/transcribe/page/scroll/body/rec/rec-actions/stop-rec")
    t.reply("voice", 200, "{\"ok\":true,\"uri\":\"file:///cache/rec-1.wav\"}")
    t.reply("voice", 500, "")
    assert t.app.state.transcribe.phase is .Failed
    assert t.text("tabs/transcribe/page/scroll/body/failed/error-text/why") == "Couldn't reach Voice Lab at 192.168.1.21. Check you're on the home Wi-Fi."
}

test "regenerate re-sends the recording" {
    let clip = Clip { id: 4, text: "Hello", dur: 2.0, uri: "file:///cache/rec-1.wav" }
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { phase: .Result, recording: "file:///cache/rec-1.wav", result: clip } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/result/actions/regen")
    assert t.app.state.transcribe.phase is .Processing
    assert t.called("voice", "transcribe").contains("file:///cache/rec-1.wav")
    t.reply("voice", 200, "{\"ok\":true,\"text\":\"Hello again\",\"dur\":2.0}")
    assert t.app.state.transcribe.result.id == 1
    assert t.app.state.transcribe.recent.len() == 1
    assert t.app.state.transcribe.recent[0].id == 4
}

test "copy copies the transcript" {
    let clip = Clip { id: 4, text: "Hello", dur: 2.0, uri: "file:///cache/rec-1.wav" }
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { phase: .Result, result: clip } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/result/actions/copy")
    assert t.called("clipboard", "copy") == "[\"Hello\"]"
    assert t.text("tabs/transcribe/page/toast/toast-text/toast-title") == "Copied"
}

test "deleting the transcript and undoing restores it" {
    let clip = Clip { id: 4, text: "Hello", dur: 2.0, uri: "file:///cache/rec-1.wav" }
    let older = Clip { id: 3, text: "Older", dur: 1.0, uri: "file:///cache/rec-0.wav" }
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { phase: .Result, result: clip, recent: [older] } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/result/actions/delete")
    assert t.app.state.transcribe.result.id == 3
    assert t.app.state.transcribe.recent.len() == 0
    assert t.text("tabs/transcribe/page/toast/toast-text/toast-title") == "Transcript deleted"
    t.tap("tabs/transcribe/page/toast/undo")
    assert t.app.state.transcribe.result.id == 4
    assert t.app.state.transcribe.recent.len() == 1
    assert t.app.state.transcribe.phase is .Result
}

test "deleting the only transcript returns to idle and undo brings it back" {
    let clip = Clip { id: 4, text: "Hello", dur: 2.0, uri: "file:///cache/rec-1.wav" }
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { phase: .Result, result: clip } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/result/actions/delete")
    assert t.app.state.transcribe.phase is .Idle
    t.tap("tabs/transcribe/page/toast/undo")
    assert t.app.state.transcribe.phase is .Result
    assert t.app.state.transcribe.result.id == 4
}

test "opening a recent transcript shows it as the result" {
    let clip = Clip { id: 4, text: "Hello", dur: 2.0, uri: "file:///cache/rec-1.wav" }
    let older = Clip { id: 3, text: "Older", dur: 1.0, uri: "file:///cache/rec-0.wav" }
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { phase: .Result, result: clip, recent: [older] } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/recent/row-3/line/open-3")
    assert t.app.state.transcribe.result.id == 3
    assert t.app.state.transcribe.recent.len() == 1
    assert t.app.state.transcribe.recent[0].id == 4
}

test "a recent transcript can be shared and deleted from its row menu" {
    let clip = Clip { id: 4, text: "Hello", dur: 2.0, uri: "file:///cache/rec-1.wav" }
    let older = Clip { id: 3, text: "Older", dur: 1.0, uri: "file:///cache/rec-0.wav" }
    let t = native.Test.open<State, Msg>(State { tab: .Transcribe, transcribe: Voice { phase: .Result, result: clip, recent: [older] } }, draw, on)
    t.tap("tabs/transcribe/page/scroll/body/recent/row-3/line/more-3")
    t.tap("tabs/transcribe/page/scroll/body/recent/row-3/actions/share-3")
    assert t.called("share", "text") == "[\"Older\"]"
    t.tap("tabs/transcribe/page/scroll/body/recent/row-3/line/more-3")
    t.tap("tabs/transcribe/page/scroll/body/recent/row-3/actions/delete-3")
    assert t.app.state.transcribe.recent.len() == 0
    assert t.app.state.transcribe.result.id == 4
}
```

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `npm test` — expected: failures on missing paths and on compiling with the new arms.

- [ ] **Step 3: Add the `on` arms in `src/main.blood`**

- `.CancelRec`: if `s.transcribe.phase is .Recording`: if `s.transcribe.elapsed >= 2` → `cmds.ask("Discard recording?", "The recording will be deleted and not transcribed.", [native.Choice { label: "Keep recording", msg: .KeepRec, cancel: true }, native.Choice { label: "Discard", msg: .DiscardRec, danger: true }])`; else discard immediately (below).
- `.KeepRec`: nothing.
- `.DiscardRec` (and the immediate branch of `CancelRec`): `s.transcribe.phase = .Idle; s.transcribe.elapsed = 0; s.transcribe.recording = ""; s.transcribe.error = ""; cmds.call("voice", "recordCancel", "[]")`.
- `.Retry`: if `s.transcribe.recording.len() > 0` → `s.transcribe.phase = .Processing; s.transcribe.error = ""` else `s.transcribe.phase = .Idle`.
- `.Regenerate`: if `s.transcribe.result.id != 0 && s.transcribe.result.uri.len() > 0` → `s.transcribe.recording = s.transcribe.result.uri.clone(); s.transcribe.phase = .Processing; s.transcribe.error = ""`.
- `.Copy(id)`: `let c = s.transcribe.clip(id)`; return if `c.id == 0`; `cmds.copy_text(c.text)`; `s.menu = 0`; `s.say("Copied", "Copied to the clipboard")`.
- Remove `_ => {}` (all variants must now be matched; if the compiler flags a missing variant, add its arm rather than re-adding the catch-all).

- [ ] **Step 4: Draw the remaining transcribe views in `src/transcribe.blood`**

- `.Failed`: col `failed` (`background: look.error_container, radius: 16.0, padding: 16.0, gap: 10.0`): row `error-head` (`gap: 12.0, align: .Start`): `icon(mut v, "glyph", .Alert, look.on_error_container, 22.0)` + col `error-text` (`flex: 1.0, gap: 2.0`): text `title` "Transcription failed" (16/24 Medium look.on_error_container), text `why` `t.error` (14/20 look.on_error_container); if `t.recording.len() > 0`: text `saved` "Your recording is saved on the phone, so you can try again." (14/20 look.on_error_container); row `error-actions` (`justify: .End, gap: 8.0`): `v.button("type-instead", "Type instead", .TypeInstead, <ghost with color look.on_error_container>)`, `v.button("retry", "Retry", .Retry, small primary)`.
- `.Result` card, after the `transcript` field: row `actions` (`gap: 4.0, align: .Center, wrap: true`): `v.button("copy", "Copy", .Copy(t.result.id), <tonal: height 44.0, padding_x 14.0, radius 22.0, background look.primary_container, color look.on_primary_container, font_size 14.0, weight .Medium>)`, `v.button("share", "Share", .Share(.Transcribe, t.result.id), ghost)`, if `t.result.uri.len() > 0` `v.button("regen", "Regenerate", .Regenerate, ghost)`, `v.button("delete", "Delete", .Delete(.Transcribe, t.result.id), <ghost with color look.error>)`.
- `recent_section(s, mut v, look)` (private in `transcribe.blood`): col `recent` (`gap: 4.0`): row `recent-head` (`justify: .Between, align: .Center`): text `recent-title` "Recent transcripts" (16/24 Medium ink), text `recent-count` `"${s.transcribe.recent.len()}"` (12/16 soft); empty (`len == 0`): col `empty` (`align: .Center, gap: 4.0, padding_y: 24.0, radius: 16.0, background: look.card`): text `empty-title` "No transcripts yet" (16/24 Medium ink), text `empty-note` "Tap the mic and say something" (14/20 soft); else `for k in 0..len` with `let c = s.transcribe.recent[len - 1 - k]`: col `row-${c.id}` (`gap: 4.0, padding_y: 4.0`):
  - row `line` (`gap: 8.0, align: .Center`): col `copy-${c.id}` (44×44 circle, background look.card_high, center, press_opacity 0.6) with `v.on_press(.Copy(c.id))`, `v.label("Copy transcript")`, `icon(mut v, "glyph", .Copy, look.primary, 20.0)`; col `open-${c.id}` (`flex: 1.0, gap: 2.0, padding_y: 6.0, press_opacity: 0.6`) with `v.on_press(.Open(.Transcribe, c.id))`, `v.lines("row-title-${c.id}", c.text, 1, <14/20 Medium ink>)`, `v.text("row-meta-${c.id}", if c.dur > 0.0 { "${dur_text(c.dur)} audio" } else { "Typed" }, <12/16 soft>)`; col `more-${c.id}` (44×44 circle, background look.card_high, center, press_opacity 0.6) with `v.on_press(.Menu(c.id))`, `v.label("More actions")`, `icon(mut v, "glyph", .More, look.ink, 20.0)`;
  - if `s.menu == c.id`: row `actions` (`gap: 8.0`): `v.button("share-${c.id}", "Share", .Share(.Transcribe, c.id), ghost)`, `v.button("delete-${c.id}", "Delete", .Delete(.Transcribe, c.id), <ghost color look.error>)`.
- Call `recent_section(s, mut v, look)` at the end of `body` in `.Idle` and in `.Result` (after the result card). Draw `toast_view` as already done.

- [ ] **Step 5: Run the tests**

Run: `npm test` — expected: all Blood tests and 8 Node tests pass. Then `blood check` — expected: no errors or warnings.

- [ ] **Step 6: Commit**

```sh
git add src/main.blood src/transcribe.blood src/transcribe_tests.blood
git commit -m "add transcribe cancel confirm, failure retry, actions and recent transcripts"
```

---

## After the last task

1. Run `npm test` once more on the final tree; record the test count in the report.
2. Whole-branch review (subagent-driven-development `references/final-review.md`), fix wave if needed.
3. Tell the user: files changed, `npm test` result, and how to run it on the phone (`npm start` then Expo Go, phone on the same Wi-Fi as `192.168.1.21`; first generate may take 1–3 minutes while the server loads the model). Undo is `git revert` of the task commits (or `git reset --hard <initial>` before pushing anywhere; nothing is pushed).
4. Known limits to state honestly: release APK will need `expo-build-properties` (`android.usesCleartextTraffic: true`) and the `expo-audio` plugin prebuild; Recent is per-session (recent lists live in State only); Expo Go recording permission dialog was not observed in the automated tests (only simulated); iOS layout was not tried.




