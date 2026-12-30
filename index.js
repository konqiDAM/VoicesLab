import { services } from 'blood-native'
import 'blood-native/entry'

let made
function voice() {
  if (typeof require !== 'function') throw new Error('The browser preview has no audio.')
  const { voiceModule } = require('./voice.js')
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
