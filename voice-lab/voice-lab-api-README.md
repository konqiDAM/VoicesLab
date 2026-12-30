# Voice Lab API — how another agent loads this locally

Updated 2026-12-30. All CT 110 voice-lab APIs in one Postman collection (v2.1 JSON) plus a single reference page.

## Files

- `voice-lab-api.postman.collection.json` — 29 requests in 5 folders:
  - `00` Health for all three services
  - `01` Pocket/Phonon TTS (`:5000`): voices, talk (`/generate`), errors
  - `02` Speech-to-Text STT (`:5002`): health, `/transcribe` raw audio, errors
  - `03` CHIMERA talk (`:5003`): voices, tunes, `/generate`, errors
  - `04` CHIMERA singing (`:5003`): `/sing`, errors
- `voice-lab-api.md` — single-page API reference with curl/Python examples and error tables.
- `voice-lab-api-samples/hello-en.wav`, `hola-es.wav` — sample audio for the STT `POST /transcribe` request (set it as Binary body in Postman, or `--data-binary @file` in curl).

## Load from local

- **Samba:** `\\192.168.1.14\Archivos\backup\voice-lab-api.postman.collection.json` (and `voice-lab-api-README.md`, `voice-lab-api-samples/`, `voice-lab-api.md`). Inside CT 103 that is `/data/backup/...`.
- **CT 104 local copies:** `/home/agent/voice-lab-api.postman.collection.json`, `/home/agent/voice-lab-api.md`, `/home/agent/voice-lab-api-samples/`.
- **Postman:** File → Import the JSON. Variables already default to `http://voice-lab.homelab.konqi.fyi:5000` (`baseUrl`), `:5002` (`sttBaseUrl`), `:5003` (`chimeraBaseUrl`). No auth/TLS; LAN-only.
- **Agent without Postman:** the JSON is plain data. Read it with Python, e.g.:

```python
import json
c = json.load(open("/home/agent/voice-lab-api.postman.collection.json"))
for folder in c["item"]:
    for it in folder["item"]:
        print(folder["name"], "|", it["name"], "|", it["request"]["method"], it["request"]["url"]["raw"])
```

Request bodies are raw JSON strings under `request.body.raw`; use the curl examples in `voice-lab-api.md` to call them.

## Endpoints at a glance

| Service | Base | Key endpoints |
|---|---|---|
| Pocket/Phonon TTS | `http://voice-lab.homelab.konqi.fyi:5000` | `GET /health`, `GET /voices?language=english\|spanish`, `POST /generate` |
| STT | `http://voice-lab.homelab.konqi.fyi:5002` | `GET /health`, `POST /transcribe` (raw audio bytes) |
| CHIMERA | `http://voice-lab.homelab.konqi.fyi:5003` | `GET /health`, `GET /voices?language=...`, `GET /tunes`, `POST /generate`, `POST /sing` |

Full docs: `/home/agent/docs/18-voice-lab.md` on CT 104 (operational history/config) and `voice-lab-api.md` here.
