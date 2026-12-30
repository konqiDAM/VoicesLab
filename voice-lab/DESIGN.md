# Voice Lab — app design

Android app (Blood Native, Expo SDK 58) over the LAN voice-lab APIs in this folder.
Bottom tabs: **Speak | Sing | Transcribe**. Light and dark from day one.
Prototype: `prototype.html` (open in a browser, or `frame.mjs --phone`).

## API mapping

Host `http://192.168.1.21` (also `voice-lab.homelab.konqi.fyi`), LAN only, no auth.

| Tab | Call | Request | Response |
|---|---|---|---|
| Speak | `POST :5000/generate` | `{"text","voice","language"}` | WAV 24 kHz mono 16-bit |
| Sing | `POST :5003/sing` | `{"lyrics","voice","language","tune"}` | WAV 48 kHz mono 16-bit |
| Transcribe | `POST :5002/transcribe` | raw audio bytes, `Content-Type: application/octet-stream` | JSON `{"text","duration_s","elapsed_ms"}` |

- Speak voices: english `eponine`, `eve`, `jane`, `mary`, `itskxtlyn`; spanish `candela`, `borja`.
- Sing voices: `chimera_female`, `chimera_male`, `chimera_child` (both languages); tunes `joyful` (default), `somber`, `playful`, `gentle`, `dreamy`, `twinkle`.
- Limits: text ≤ 2000 chars, lyrics ≤ 1000 chars, audio ≤ 25 MiB / ≤ 600 s. First call loads the model; allow 120–180 s. Requests are serialized.
- Errors are JSON `{"error":"..."}` with 4xx/5xx.

## JS bridge (`index.js`, `services.add('voice', …)`)

`v.fetch` returns `response.text()` only, so WAV bytes never cross into Blood. The JS service does the binary work; Blood calls it with `v.call` (args = JSON array string) and gets JSON back.

```js
services.add('voice', {
  async generate(url, payload, name) {        // POST JSON → File(Paths.cache, name) → { ok, uri, error }
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    if (!res.ok) return { ok: false, error: (await res.json().catch(() => ({}))).error || `HTTP ${res.status}` }
    const file = new File(Paths.cache, name)
    await file.write(new Uint8Array(await res.arrayBuffer()))
    return { ok: true, uri: file.uri }
  },
  async transcribe(url, uri) {                // read file bytes → POST octet-stream → { ok, text, duration_s, error }
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: await new File(uri).bytes() })
    const data = await res.json().catch(() => ({}))
    return res.ok ? { ok: true, text: data.text, duration_s: data.duration_s } : { ok: false, error: data.error || `HTTP ${res.status}` }
  },
  play(uri) { /* createAudioPlayer({ uri }); status → emit 'voice' 'ended' */ return true },
  stop() { /* player.pause(); seekTo(0) */ return true },
  async share(uri, mime) { await Sharing.shareAsync(uri, { mimeType: mime }); return true },
  async recordStart() { /* expo-audio AudioStream → 16 kHz mono int16 WAV in cache → { ok, uri } */ },
  async recordStop() { /* → { ok, uri, duration } */ },
  async recordCancel() { /* delete temp file */ },
  addListener(event, cb) { /* playback ended / meter events */ },
})
```

- Packages: `npx expo install expo-audio expo-sharing` (both ship in Expo Go; a dev/release build needs the `expo-audio` config plugin for `RECORD_AUDIO`).
- Recording: `AudioModule.requestRecordingPermissionsAsync()` then `setAudioModeAsync({ allowsRecording: true })`; WAV 16 kHz mono int16 via `AudioModule.AudioStream` (m4a via `AudioRecorder` also works for STT).
- Release builds need cleartext HTTP: `expo-build-properties` → `android.usesCleartextTraffic: true` (Expo Go and debug builds allow it).
- Errors shown to the user never include raw HTTP codes: map to "Couldn't reach Voice Lab at 192.168.1.21 — same Wi-Fi?" or the API's `error` text.

## Screens

### Speak (and Sing, same shape)

1. Top app bar: title, language segmented `EN | ES` (Speak/Sing only).
2. Text field (multiline, visible label, char count `n / 2000` or `n / 1000`, max length enforced).
3. Voice chips — single-select, horizontal wrap; selected has a check. Sing adds a tune chip row.
4. One filled primary button: **Generate** (Speak) / **Sing** (Sing). Disabled while empty or busy.
5. Result card: play/pause ≥ 48 dp, waveform progress, elapsed / total (tabular), title snippet, `voice · language` meta, Share, overflow menu (Share, Delete).
6. Recent list: rows (play, title 1 line ellipsis, `voice · 0:04`, overflow). Delete → toast with **Undo**.
7. Empty state: "Nothing yet — pick a voice and write something to hear it."

States: idle → generating (button keeps label + spinner, disabled; result-shaped skeleton card so layout doesn't jump) → success (card + toast "Clip ready") / error (inline card "Couldn't reach Voice Lab…" + Retry, inputs kept).

### Transcribe

1. Idle: big mic button (80 dp), "Tap to record", "Speech is transcribed on your Voice Lab server", secondary "Type instead".
2. First tap → permission rationale card ("Voice Lab uses your microphone… audio goes to your server at 192.168.1.21") with one **Continue** → system permission dialog. Denied → inline card + "Open settings" + "Type instead".
3. Recording: red dot + word **Recording** + timer (tabular), level meter, Stop (filled, 64 dp) and Cancel (✕). Cancel after > 2 s asks "Discard recording?"; under 2 s discards immediately.
4. Processing: "Preparing transcript…" + skeleton lines; recording file kept in cache.
5. Result: editable transcript, meta `3.2 s audio`, actions Copy (toast "Copied"), Share, Regenerate, Delete (toast + Undo). No auto keyboard.
6. Error: "Transcription failed — your recording is saved" + Retry + Type instead.
7. Recent transcripts list.

## Design tokens

M3 roles as Blood `native.rgb` constants, light / dark pairs. Accent palette chosen in prototype: **Indigo** (default) or **Teal**.

| Role | Indigo light | Indigo dark | Teal light | Teal dark |
|---|---|---|---|---|
| primary | `#4F46E5` | `#C0C1FF` | `#006A6A` | `#4FD8D8` |
| onPrimary | `#FFFFFF` | `#2A249B` | `#FFFFFF` | `#003737` |
| primaryContainer | `#E0E0FF` | `#433CA6` | `#9CF6F6` | `#005050` |
| onPrimaryContainer | `#1B1464` | `#E0E0FF` | `#002020` | `#9CF6F6` |
| surface | `#FDFBFF` | `#131318` | `#F8FAF9` | `#101414` |
| surfaceContainer | `#F1EFF7` | `#1F1F25` | `#EBF1F0` | `#1B2120` |
| surfaceContainerHigh | `#E9E7F0` | `#2A2A31` | `#E2E9E8` | `#262D2C` |
| onSurface | `#1B1B21` | `#E4E1E9` | `#171D1D` | `#DFE4E3` |
| onSurfaceVariant | `#46464F` | `#C7C5D0` | `#3F4948` | `#BEC9C8` |
| outline | `#767680` | `#91909A` | `#6F7979` | `#889392` |
| outlineVariant | `#C7C5D0` | `#46464F` | `#BEC9C8` | `#3F4948` |
| error | `#B3261E` | `#F2B8B5` | same | same |
| errorContainer | `#F9DEDC` | `#8C1D18` | same | same |
| success | `#1E7B34` | `#7DDA94` | same | same |

Type (px = dp/sp): title large 22/28 medium · title medium 16/24 medium · body large 16/24 · body medium 14/20 · label large 14/20 medium · label medium 12/16 medium · caption 12/16.
Spacing 4/8 grid: page padding 16, group gaps 12–16. Radii: chips 8, fields/cards 12, buttons 24 (full pill), dialogs 28. Touch targets ≥ 48 dp, ≥ 8 dp apart.
Motion 100–300 ms; reduce-motion = fades only. Haptics: chip select (light), generate start (light), success/error notification.
Nav bar: 64 dp + bottom inset, icon + label, active = primaryContainer pill behind icon + primary color.

## Out of scope (v1)

- Voice cloning upload (the `voiceCloning/` folder is reference material only).
- Persisting clips across app restarts (cache files; Recent is per-session).
- Release-build cleartext config and native rebuild (`expo-build-properties`, `expo-audio` plugin).
- iOS layout (same code, untested).
