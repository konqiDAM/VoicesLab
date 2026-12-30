'use strict'

function wavSeconds(bytes) {
  if (!bytes || bytes.length < 44) return 0
  const tag = (at) =>
    String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return 0
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let byteRate = 0
  let at = 12
  while (at + 8 <= bytes.length) {
    const id = tag(at)
    const size = view.getUint32(at + 4, true)
    if (id === 'fmt ' && at + 20 <= bytes.length) {
      byteRate = view.getUint32(at + 16, true)
    }
    if (id === 'data') return byteRate > 0 ? size / byteRate : 0
    at += 8 + size + (size & 1)
  }
  return 0
}

function voiceModule(deps) {
  const listeners = {}
  let player = null
  let rec = null

  function emit(event, data) {
    const run = listeners[event]
    if (run) run(data)
  }

  function releasePlayer() {
    if (!player) return
    const p = player
    player = null
    try {
      p.remove()
    } catch {}
  }

  async function errorText(res) {
    try {
      const data = await res.json()
      return (data && data.error) || ''
    } catch {
      return ''
    }
  }

  async function generate(url, payload, name) {
    const res = await deps.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    })
    if (!res.ok) return { ok: false, error: await errorText(res) }
    const bytes = new Uint8Array(await res.arrayBuffer())
    const file = new deps.File(deps.Paths.cache, name)
    await file.write(bytes)
    return { ok: true, uri: file.uri, dur: wavSeconds(bytes) }
  }

  async function transcribe(url, uri) {
    const bytes = await new deps.File(uri).bytes()
    const res = await deps.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes,
    })
    let data = {}
    try {
      data = (await res.json()) || {}
    } catch {}
    if (!res.ok) return { ok: false, error: data.error || '' }
    return { ok: true, text: data.text || '', dur: Number(data.duration_s) || 0 }
  }

  function play(uri) {
    const A = deps.audio()
    releasePlayer()
    A.setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {})
    try {
      const p = A.createAudioPlayer({ uri }, { updateInterval: 200 })
      player = p
      p.addListener('playbackStatusUpdate', (st) => {
        if (player !== p) return
        const done = !!st.didJustFinish
        emit('player', {
          playing: !!st.playing,
          at: Number(st.currentTime) || 0,
          dur: Number(st.duration) || 0,
          done,
        })
        if (done) releasePlayer()
      })
      p.play()
      return true
    } catch {
      releasePlayer()
      emit('player', { playing: false, at: 0, dur: 0, done: true })
      return true
    }
  }

  function stop() {
    if (player) {
      try {
        player.pause()
      } catch {}
      try {
        Promise.resolve(player.seekTo(0)).catch(() => {})
      } catch {}
    }
    return true
  }

  async function share(uri, mime) {
    const S = deps.sharing()
    if (!(await S.isAvailableAsync())) return false
    await S.shareAsync(uri, { mimeType: mime, dialogTitle: 'Share audio' })
    return true
  }

  async function recordStart() {
    const A = deps.audio()
    let stream = null
    try {
      const perm = await A.requestRecordingPermissionsAsync()
      if (!perm.granted) return { ok: false, denied: true }
      await A.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      const file = new deps.File(deps.Paths.cache, 'rec-' + Date.now() + '.wav')
      stream = new A.AudioModule.AudioStream({
        sampleRate: 16000,
        channels: 1,
        encoding: 'int16',
      })
      await stream.start()
      await stream.startFileRecordingAsync({ uri: file.uri })
      rec = { stream, uri: file.uri }
      return { ok: true, uri: file.uri }
    } catch {
      if (stream) await stopStream(stream)
      try {
        await A.setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
      } catch {}
      return { ok: false, error: "Couldn't start recording" }
    }
  }

  async function stopStream(stream) {
    try {
      await stream.stopFileRecordingAsync()
    } catch {}
    try {
      stream.stop()
    } catch {}
    try {
      stream.release()
    } catch {}
  }

  async function recordStop() {
    if (!rec) return { ok: false }
    const { stream, uri } = rec
    rec = null
    await stopStream(stream)
    try {
      await deps.audio().setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
    } catch {}
    return { ok: true, uri }
  }

  async function recordCancel() {
    if (rec) {
      const { stream, uri } = rec
      rec = null
      await stopStream(stream)
      try {
        const file = new deps.File(uri)
        if (file.exists) file.delete()
      } catch {}
      try {
        await deps.audio().setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
      } catch {}
    }
    return true
  }

  function settings() {
    deps.linking().openSettings()
    return true
  }

  function addListener(event, run) {
    listeners[event] = run
    return {
      remove() {
        if (listeners[event] === run) delete listeners[event]
      },
    }
  }

  return {
    generate,
    transcribe,
    play,
    stop,
    share,
    recordStart,
    recordStop,
    recordCancel,
    settings,
    addListener,
  }
}

module.exports = { voiceModule, wavSeconds }
