# Voice Lab API — CT 110 (Pocket/Phonon TTS · STT · CHIMERA)

Single reference for the CT 110 voice-lab APIs (all **LAN-only, unauthenticated, HTTP**; no TLS/public exposure).
Full operational docs: `/home/agent/docs/18-voice-lab.md` on CT 104.

| Service | Base URL | Port |
|---|---|---|
| Pocket/Phonon TTS | `http://voice-lab.homelab.konqi.fyi:5000` | 5000 |
| Speech-to-Text (Parakeet) | `http://voice-lab.homelab.konqi.fyi:5002` | 5002 |
| CHIMERA TTS (talk + singing) | `http://voice-lab.homelab.konqi.fyi:5003` | 5003 |

Direct IP fallback: `192.168.1.21`. Every endpoint returns `Cache-Control: no-store`; errors are JSON `{"error":"..."}` (never HTML), exception detail only in the service journal.

## Postman collection + agent loading

- **Updated collection (all 3 services, 29 requests, 2026-12-30):**
  - CT 104 local: `/home/agent/voice-lab-api.postman.collection.json`
  - Samba: `\\192.168.1.14\Archivos\backup\voice-lab-api.postman.collection.json` (from CT 103: `/data/backup/voice-lab-api.postman.collection.json`)
  - Collection variables already default to the three base URLs above: `baseUrl`, `sttBaseUrl`, `chimeraBaseUrl`, `voiceLabHost`.
  - Postman: **File → Import** the JSON file; no auth headers needed.
- **Agent quick load:** the JSON is plain Postman v2.1. Read it directly from `/home/agent/voice-lab-api.postman.collection.json` (CT 104) or copy it from CT 103 `/data/backup/voice-lab-api.postman.collection.json`. Variables are in `.variable`; requests are under `.item[*].item[*]` with `request.method`, `request.url.raw`, `request.body`. No Postman install is needed — use the curl/Python examples below.
- **Samba companion files** (`\\192.168.1.14\Archivos\backup\`):
  - `voice-lab-api-README.md` — small explanation/how-to for another agent.
  - `voice-lab-api-samples/hello-en.wav` and `hola-es.wav` — sample audio for the STT request.
  - `voice-lab-api.md` — copy of this reference.
- Old collection backup: `/home/agent/archive/docs-backups/2026-12-30-voice-lab-api-bak.tar.gz`.

---

## 1. Pocket / Phonon TTS — `http://voice-lab.homelab.konqi.fyi:5000`

Generation is serialized (one at a time). English uses Pocket; Spanish routes to Phonon (`candela`, `borja`). Lazy model load / 1800 s idle unload; allow 120–180 s timeouts for long text.

### `GET /health`
→ `200 {"status":"healthy"}`

### `GET /voices?language=english|spanish`
→ `200 {"voices":[...],"models":[...],"default_model":"...","tiers":{...},"default_tier":"..."}`

- English voices today: `eponine`, `eve`, `jane`, `mary`, `itskxtlyn`; raw models incl. `english`, `english_18m_refl_2026-10` (default fast) and tiers `full`/`fast`/`faster`/`lightning`.
- Spanish voices: `candela`, `borja`; `models:["spanish"]`, `tiers:{"full":"spanish"}`, `default_tier:"full"`.

### `POST /generate`
JSON `{"text": str ≤2000, "voice": str, "language": "english"|"spanish" (recommended), "model": optional}` → `200 audio/wav` (RIFF **24 kHz mono 16-bit PCM**).

```sh
curl -s -X POST http://voice-lab.homelab.konqi.fyi:5000/generate \
  -H 'Content-Type: application/json' \
  -d '{"text":"Hello from the API.","voice":"eve","language":"english"}' -o pocket-en.wav

curl -s -X POST http://voice-lab.homelab.konqi.fyi:5000/generate \
  -H 'Content-Type: application/json' \
  -d '{"text":"Hola desde la API.","voice":"candela","language":"spanish"}' -o pocket-es.wav
```

Tier aliases: english `full`→`english` (100M), `fast`→`english_18m_refl_2026-10`, `faster`→`english_7m_refl_2026-10`, `lightning`→`english_2m_refl_2026-10`; spanish any alias → `spanish`. Omit `model` for the service default.

Errors: `400` JSON — `invalid JSON`, `empty text`, `text too long (max 2000 characters)`, `missing voice`, `unknown voice: X` / `unknown voice for <lang>: X`, `unknown model: X` / `unknown model for <lang>: X`, `unknown language: X`, `ambiguous voice, specify language: X`; `404 not found`; `500 internal error`.

## 2. Speech-to-Text — `http://voice-lab.homelab.konqi.fyi:5002`

Parakeet TDT 0.6B v3 int8 (sherpa-onnx), offline. Raw audio body (no multipart): any ffmpeg-decodable format (WAV, Ogg/Opus, MP3…) ≤ 25 MiB, decoded ≤ 600 s. Serialized; allow 120 s timeout.

### `GET /health`
→ `200 {"status":"healthy"}`

### `POST /transcribe`
Header `Content-Type: application/octet-stream`; body = raw audio bytes.
→ `200 {"text":"...","duration_s":3.2,"elapsed_ms":1234}` (silent audio → `text:""`).

```sh
curl -s -X POST http://voice-lab.homelab.konqi.fyi:5002/transcribe \
  -H 'Content-Type: application/octet-stream' --data-binary @hello-en.wav
# sample files: voice-lab-api-samples/hello-en.wav | hola-es.wav
```

Errors: `400` JSON `empty audio`, `invalid audio`, `invalid content length`, `incomplete body`; `413 request body too large`; `404 not found`; `500 internal error`.

## 3. CHIMERA TTS (talk + singing) — `http://voice-lab.homelab.konqi.fyi:5003`

Physical-modelling voice (not neural); MIT, pinned `jamesondh/chimera-vocal-synth` commit `f277ac4`. Serialized renders; timeout 180 s. **API voice keys are base names** `chimera_male`, `chimera_female`, `chimera_child`; the Telegram bot's `_en`/`_es` keys are a bot UI layer (bot maps them to base + forced language).

### `GET /health`
→ `200 {"status":"healthy"}`

### `GET /voices?language=english|spanish`
→ `200 {"voices":["chimera_male","chimera_female","chimera_child"]}` (same three both languages; missing/unknown language → `400 missing language` / `unknown language: X`).

### `GET /tunes`
→ `200 {"tunes":["joyful","somber","playful","gentle","dreamy","twinkle"],"default_tune":"joyful"}`

### `POST /generate` — talk
JSON `{"text": str ≤2000, "voice": "chimera_male"|"chimera_female"|"chimera_child", "language": "english"|"spanish"}` → `200 audio/wav` (RIFF **48 kHz mono 16-bit PCM**).

```sh
curl -s -X POST http://voice-lab.homelab.konqi.fyi:5003/generate \
  -H 'Content-Type: application/json' \
  -d '{"text":"Hello from CHIMERA.","voice":"chimera_female","language":"english"}' -o chimera-en.wav
```

### `POST /sing` — singing
JSON `{"lyrics": str ≤1000, "voice": "chimera_male"|"chimera_female"|"chimera_child", "language": "english"|"spanish", "tune": optional}` → `200 audio/wav` (RIFF **48 kHz mono 16-bit PCM**). Default tune `joyful`; tunes: `joyful` (104 bpm), `somber` (76), `playful` (120), `gentle` (96), `dreamy` (84), `twinkle` (100). Syllables are fitted to tune phrases (split/merge notes, melisma held vowels, one phraseEnd per line, male −12 semitones).

```sh
curl -s -X POST http://voice-lab.homelab.konqi.fyi:5003/sing \
  -H 'Content-Type: application/json' \
  -d '{"lyrics":"Hello there my friend, sing with me again.","voice":"chimera_female","language":"english","tune":"joyful"}' -o sing.wav
```

CHIMERA errors: `400` JSON — `invalid JSON`, `empty text` / `empty lyrics`, `text too long (max 2000 characters)` / `lyrics too long (max 1000 characters)`, `missing voice`, `unknown voice: X`, `missing language`, `unknown language: X`, `missing tune`, `unknown tune: X`, `lyrics have no syllables`; `413 request body too large`; `404 not found`; `500 internal error`.

## Python (stdlib) minimal client

```python
import json, urllib.request

def voice_lab_post(base, path, payload):
    req = urllib.request.Request(
        base + path,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        return r.read()          # WAV bytes (RIFF) for /generate, /sing

wav = voice_lab_post("http://voice-lab.homelab.konqi.fyi:5000", "/generate",
                     {"text": "Hello", "voice": "eve", "language": "english"})
wav = voice_lab_post("http://voice-lab.homelab.konqi.fyi:5003", "/sing",
                     {"lyrics": "Hello my friend", "voice": "chimera_female",
                      "language": "english", "tune": "joyful"})
```

## Notes
- No auth, no TLS, no public exposure; ports bind `192.168.1.21` only. The Pi-hole name `voice-lab.homelab.konqi.fyi` resolves to `192.168.1.21`.
- CT 104 Telegram bot `127.0.0.1:8877/send` (Bearer token) is loopback-only and not part of this LAN collection; see `docs/13-telegram-bot.md` → Outbound send API.
