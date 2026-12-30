const test = require('node:test')
const assert = require('node:assert/strict')
const { voiceModule, wavSeconds } = require('../voice.js')

function makeWav(byteRate, dataBytes) {
  const buf = new Uint8Array(44 + dataBytes)
  const dv = new DataView(buf.buffer)
  const ascii = (off, s) => {
    for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i)
  }
  ascii(0, 'RIFF')
  dv.setUint32(4, 36 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  dv.setUint32(16, 16, true)
  dv.setUint16(20, 1, true)
  dv.setUint16(22, 1, true)
  dv.setUint32(24, byteRate / 2, true)
  dv.setUint32(28, byteRate, true)
  dv.setUint16(32, 2, true)
  dv.setUint16(34, 16, true)
  ascii(36, 'data')
  dv.setUint32(40, dataBytes, true)
  return buf
}

function res(ok, body, json) {
  return {
    ok,
    status: ok ? 200 : 400,
    arrayBuffer: async () => (body ? body.buffer : new ArrayBuffer(0)),
    json: async () => (typeof json === 'function' ? json() : json),
  }
}

function fakeFetch(handler) {
  const calls = []
  const fetch = async (url, opts) => {
    calls.push({ url, opts })
    return handler(url, opts)
  }
  fetch.calls = calls
  return fetch
}

function deps(over = {}) {
  const states = new Map()
  const stateFor = (uri) => {
    if (!states.has(uri)) states.set(uri, { bytes: null, exists: false, deleted: 0 })
    return states.get(uri)
  }
  class FakeFile {
    constructor(...args) {
      this.uri = args.length === 1 ? args[0] : 'file:///cache/' + args[1]
      this._s = stateFor(this.uri)
    }
    async write(bytes) {
      this._s.bytes = bytes
      this._s.exists = true
    }
    async bytes() {
      return this._s.bytes
    }
    get exists() {
      return this._s.exists
    }
    set exists(v) {
      this._s.exists = v
    }
    delete() {
      this._s.exists = false
      this._s.deleted++
    }
  }
  return {
    fetch: over.fetch,
    File: FakeFile,
    Paths: { cache: 'cache' },
    audio: over.audio,
    sharing: over.sharing,
    linking: over.linking,
    files: states,
  }
}

function makeAudio(opts = {}) {
  const log = { modes: [], permCalls: 0, granted: true, streams: [], players: [] }
  class AudioStream {
    constructor(options) {
      this.options = options
      this.calls = []
      this.recordOpts = null
      log.streams.push(this)
    }
    async start() {
      this.calls.push('start')
    }
    async startFileRecordingAsync(o) {
      this.calls.push('startFileRecordingAsync')
      this.recordOpts = o
      if (opts.onRecord) opts.onRecord(o.uri)
      return { uri: o.uri }
    }
    async stopFileRecordingAsync() {
      this.calls.push('stopFileRecordingAsync')
    }
    stop() {
      this.calls.push('stop')
    }
    release() {
      this.calls.push('release')
    }
  }
  const audio = {
    AudioModule: { AudioStream },
    async requestRecordingPermissionsAsync() {
      log.permCalls++
      return { granted: log.granted }
    },
    async setAudioModeAsync(mode) {
      log.modes.push(mode)
    },
    createAudioPlayer(source, options) {
      const player = {
        source,
        options,
        calls: [],
        statusCb: null,
        addListener(event, cb) {
          if (event === 'playbackStatusUpdate') this.statusCb = cb
          return { remove() {} }
        },
        play() {
          this.calls.push('play')
        },
        pause() {
          this.calls.push('pause')
        },
        seekTo(seconds) {
          this.calls.push('seekTo:' + seconds)
          return Promise.resolve()
        },
        remove() {
          this.calls.push('remove')
        },
      }
      log.players.push(player)
      return player
    },
  }
  return { audio, log }
}

test('wavSeconds reads the header', () => {
  assert.ok(Math.abs(wavSeconds(makeWav(48000, 96000)) - 2) < 1e-6)
  assert.equal(wavSeconds(new Uint8Array(4)), 0)
})

test('generate writes a wav and reports duration', async () => {
  const wav = makeWav(48000, 48000)
  const fetch = fakeFetch(() => res(true, wav))
  const d = deps({ fetch })
  const mod = voiceModule(d)
  const payload = JSON.stringify({ text: 'hi', voice: 'eve', language: 'english' })
  const r = await mod.generate('http://192.168.1.21:5000/generate', payload, 'speak-1.wav')
  assert.equal(r.ok, true)
  assert.equal(r.uri, 'file:///cache/speak-1.wav')
  assert.ok(Math.abs(r.dur - 1) < 1e-6)
  const stored = await new d.File(r.uri).bytes()
  assert.equal(stored.length, wav.length)
  const call = fetch.calls[0]
  assert.equal(call.url, 'http://192.168.1.21:5000/generate')
  assert.equal(call.opts.method, 'POST')
  assert.equal(call.opts.headers['Content-Type'], 'application/json')
  assert.equal(call.opts.body, payload)
})

test('generate returns the server error text', async () => {
  const d1 = deps({
    fetch: fakeFetch(() =>
      res(false, null, { error: 'text too long (max 2000 characters)' }),
    ),
  })
  const r1 = await voiceModule(d1).generate('http://192.168.1.21:5000/generate', '{}', 'a.wav')
  assert.deepEqual(r1, { ok: false, error: 'text too long (max 2000 characters)' })

  const d2 = deps({
    fetch: fakeFetch(() =>
      res(false, null, () => {
        throw new Error('not json')
      }),
    ),
  })
  const r2 = await voiceModule(d2).generate('http://192.168.1.21:5000/generate', '{}', 'a.wav')
  assert.deepEqual(r2, { ok: false, error: '' })
})

test('transcribe posts raw bytes and reads the transcript', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4])
  const fetch = fakeFetch(() => res(true, null, { text: 'Hello', duration_s: 3.2 }))
  const d = deps({ fetch })
  const file = new d.File('file:///cache/rec.wav')
  await file.write(bytes)
  const r = await voiceModule(d).transcribe('http://192.168.1.21:5002/transcribe', file.uri)
  assert.deepEqual(r, { ok: true, text: 'Hello', dur: 3.2 })
  const call = fetch.calls[0]
  assert.equal(call.url, 'http://192.168.1.21:5002/transcribe')
  assert.equal(call.opts.method, 'POST')
  assert.equal(call.opts.headers['Content-Type'], 'application/octet-stream')
  assert.equal(call.opts.body, bytes)

  const badDeps = deps({ fetch: fakeFetch(() => res(false, null, { error: 'invalid audio' })) })
  const badFile = new badDeps.File('file:///cache/rec.wav')
  await badFile.write(bytes)
  const r2 = await voiceModule(badDeps).transcribe('http://192.168.1.21:5002/transcribe', badFile.uri)
  assert.deepEqual(r2, { ok: false, error: 'invalid audio' })
})

test('play emits player status and cleans up on finish', async () => {
  const a = makeAudio()
  const mod = voiceModule(deps({ audio: () => a.audio }))
  const events = []
  const sub = mod.addListener('player', (e) => events.push(e))

  assert.equal(mod.play('file:///cache/a.wav'), true)
  const p1 = a.log.players[0]
  assert.deepEqual(p1.source, { uri: 'file:///cache/a.wav' })
  assert.deepEqual(p1.options, { updateInterval: 200 })
  assert.ok(p1.calls.includes('play'))

  p1.statusCb({ playing: true, currentTime: 1.5, duration: 4, didJustFinish: false })
  assert.deepEqual(events[0], { playing: true, at: 1.5, dur: 4, done: false })

  p1.statusCb({ playing: false, currentTime: 4, duration: 4, didJustFinish: true })
  assert.deepEqual(events[1], { playing: false, at: 4, dur: 4, done: true })
  assert.ok(p1.calls.includes('remove'))

  mod.play('file:///cache/b.wav')
  const p2 = a.log.players[1]
  assert.equal(mod.stop(), true)
  assert.ok(p2.calls.includes('pause'))
  assert.ok(p2.calls.includes('seekTo:0'))
  assert.equal(events.length, 2)

  sub.remove()
})

test('recordStart asks permission and streams a wav', async () => {
  let d
  const a = makeAudio({
    onRecord: (uri) => {
      new d.File(uri).exists = true
    },
  })
  d = deps({ audio: () => a.audio })

  a.log.granted = false
  const mod = voiceModule(d)
  let r = await mod.recordStart()
  assert.deepEqual(r, { ok: false, denied: true })
  assert.equal(a.log.streams.length, 0)

  a.log.granted = true
  r = await mod.recordStart()
  assert.equal(r.ok, true)
  assert.ok(r.uri.endsWith('.wav'))
  assert.equal(a.log.permCalls, 2)
  const stream = a.log.streams[0]
  assert.deepEqual(stream.options, { sampleRate: 16000, channels: 1, encoding: 'int16' })
  assert.deepEqual(stream.calls, ['start', 'startFileRecordingAsync'])
  assert.deepEqual(stream.recordOpts, { uri: r.uri })
  assert.ok(a.log.modes.some((m) => m.allowsRecording === true))

  const stopped = await mod.recordStop()
  assert.deepEqual(stopped, { ok: true, uri: r.uri })
  assert.ok(stream.calls.includes('stopFileRecordingAsync'))
  assert.ok(stream.calls.includes('stop'))
  assert.deepEqual(a.log.modes[a.log.modes.length - 1], {
    allowsRecording: false,
    playsInSilentMode: true,
  })

  const r2 = await mod.recordStart()
  const stream2 = a.log.streams[1]
  assert.equal(new d.File(r2.uri).exists, true)
  assert.equal(await mod.recordCancel(), true)
  assert.equal(new d.File(r2.uri).exists, false)
  assert.ok(stream2.calls.includes('stopFileRecordingAsync'))
  assert.ok(stream2.calls.includes('stop'))
})

test('share passes the wav to the share sheet', async () => {
  const shares = []
  let available = true
  const sharing = {
    async isAvailableAsync() {
      return available
    },
    async shareAsync(uri, options) {
      shares.push({ uri, options })
    },
  }
  const mod = voiceModule(deps({ sharing: () => sharing }))

  assert.equal(await mod.share('file:///cache/a.wav', 'audio/wav'), true)
  assert.deepEqual(shares, [
    { uri: 'file:///cache/a.wav', options: { mimeType: 'audio/wav', dialogTitle: 'Share audio' } },
  ])

  available = false
  assert.equal(await mod.share('file:///cache/a.wav', 'audio/wav'), false)
  assert.equal(shares.length, 1)
})

test('settings opens app settings', () => {
  let calls = 0
  const linking = {
    openSettings() {
      calls++
    },
  }
  const mod = voiceModule(deps({ linking: () => linking }))
  assert.equal(mod.settings(), true)
  assert.equal(calls, 1)
})

test('recordStart cleans up when the stream fails', async () => {
  const a = makeAudio()
  class FailingStream extends a.audio.AudioModule.AudioStream {
    async start() {
      this.calls.push('start')
      throw new Error('start failed')
    }
  }
  a.audio.AudioModule.AudioStream = FailingStream
  const mod = voiceModule(deps({ audio: () => a.audio }))

  const r = await mod.recordStart()
  assert.deepEqual(r, { ok: false, error: "Couldn't start recording" })
  const stream = a.log.streams[0]
  assert.ok(stream.calls.includes('stop'))
  assert.ok(stream.calls.includes('release'))
  assert.deepEqual(a.log.modes[a.log.modes.length - 1], {
    allowsRecording: false,
    playsInSilentMode: true,
  })
  assert.deepEqual(await mod.recordStop(), { ok: false })
})

test('recordCancel resets the audio mode', async () => {
  let d
  const a = makeAudio({
    onRecord: (uri) => {
      new d.File(uri).exists = true
    },
  })
  d = deps({ audio: () => a.audio })
  const mod = voiceModule(d)

  const started = await mod.recordStart()
  assert.equal(started.ok, true)
  assert.equal(await mod.recordCancel(), true)
  assert.equal(new d.File(started.uri).exists, false)
  assert.deepEqual(a.log.modes[a.log.modes.length - 1], {
    allowsRecording: false,
    playsInSilentMode: true,
  })
})

test('play ignores stale status and reports a player failure', () => {
  const a = makeAudio()
  const mod = voiceModule(deps({ audio: () => a.audio }))
  const events = []
  const sub = mod.addListener('player', (e) => events.push(e))

  assert.equal(mod.play('file:///cache/a.wav'), true)
  const p1 = a.log.players[0]
  assert.equal(mod.play('file:///cache/b.wav'), true)
  const p2 = a.log.players[1]
  p1.statusCb({ playing: true, currentTime: 2, duration: 4, didJustFinish: false })
  assert.equal(events.length, 0)
  p2.statusCb({ playing: true, currentTime: 0.5, duration: 3, didJustFinish: false })
  assert.deepEqual(events, [{ playing: true, at: 0.5, dur: 3, done: false }])

  const b = makeAudio()
  b.audio.createAudioPlayer = () => {
    throw new Error('nope')
  }
  const mod2 = voiceModule(deps({ audio: () => b.audio }))
  const events2 = []
  const sub2 = mod2.addListener('player', (e) => events2.push(e))
  assert.equal(mod2.play('file:///cache/c.wav'), true)
  assert.deepEqual(events2, [{ playing: false, at: 0, dur: 0, done: true }])

  sub.remove()
  sub2.remove()
})
