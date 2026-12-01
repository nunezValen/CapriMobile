/**
 * Her voice on the phone, the same one as on Capri Desktop:
 *  1. the PC is online: Capri Desktop says it with whatever engine it uses (Fish Audio, ElevenLabs,
 *     Edge, Qwen...) and sends the audio back, so it sounds exactly the same, effects included;
 *  2. the PC is off: Fish Audio with the key and voice copied from the PC when it paired;
 *  3. or Edge's voices with the PC's voice, pitch and rate (or a good one for the language);
 *  4. and the phone's own voice only if none of those can be reached.
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { File, Paths } from 'expo-file-system'
import * as Speech from 'expo-speech'
import * as SecureStore from '../lib/secureStore'
import { link } from '../link/client'
import { fromBase64 } from '../link/crypto'
import type { VoiceShare } from '../link/protocol'
import { detectLang, LANG_LOCALES, type Lang } from '../i18n'
import { edgeSynthesize } from './edgeTts'

const SHARE_ITEM = 'capri.voice.share'

/** A natural female Edge voice per language, when the PC's own isn't for that language */
const EDGE_DEFAULTS: Record<Lang, string> = {
  en: 'en-US-AriaNeural',
  es: 'es-AR-ElenaNeural',
  pt: 'pt-BR-FranciscaNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
  it: 'it-IT-ElsaNeural',
  ja: 'ja-JP-NanamiNeural',
  ko: 'ko-KR-SunHiNeural',
  ru: 'ru-RU-SvetlanaNeural',
  zh: 'zh-CN-XiaoxiaoNeural'
}

let share: VoiceShare | null = null
let player: AudioPlayer | null = null
let playing: { done?: () => void } | null = null
let seq = 0

export async function loadVoiceShare(): Promise<void> {
  try {
    const raw = await SecureStore.getItemAsync(SHARE_ITEM)
    share = raw ? (JSON.parse(raw) as VoiceShare) : null
  } catch {
    share = null
  }
}

/** Capri Desktop sent its voice settings (on every connection): kept for when the PC is off */
export async function saveVoiceShare(next: VoiceShare | undefined): Promise<void> {
  if (!next) return
  share = next
  await SecureStore.setItemAsync(SHARE_ITEM, JSON.stringify(next))
}

export async function forgetVoiceShare(): Promise<void> {
  share = null
  await SecureStore.deleteItemAsync(SHARE_ITEM)
}

export function voiceSource(): 'pc' | 'fish' | 'edge' {
  if (link.getState() === 'online') return 'pc'
  if (share?.fish?.apiKey) return 'fish'
  return 'edge'
}

/** What a voice engine shouldn't read out: emotion tags (except for Fish), markdown, emojis */
function speakable(text: string, keepTags: boolean): string {
  let t = text
  if (!keepTags) t = t.replace(/\[[a-zA-Z0-9_\s-]+\]/g, ' ')
  return t
    .replace(/[*#_~>|`]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function viaFish(text: string): Promise<Uint8Array> {
  const f = share?.fish
  if (!f?.apiKey) throw new Error('fish: no key')
  const res = await fetch('https://api.fish.audio/v1/tts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${f.apiKey}`, 'Content-Type': 'application/json', model: f.model || 's2.1-pro-free' },
    body: JSON.stringify({ text, format: 'mp3', reference_id: f.referenceId || 'f6f9169f53244cbfb3bd8ce69bf2db10', latency: f.latency || 'balanced' })
  })
  if (!res.ok) throw new Error(`fish: HTTP ${res.status}`)
  return new Uint8Array(await res.arrayBuffer())
}

function edgeVoiceFor(lang: Lang): { voice: string; pitch?: string; rate?: string } {
  const e = share?.edge
  const pitch = e?.pitch || '+28Hz'
  const rate = e?.rate || '+25%'
  // The PC's chosen voices when they fit the language of the line
  if (e?.voice && e.voice.toLowerCase().startsWith(`${lang}-`)) return { voice: e.voice, pitch, rate }
  if (e?.voiceEs && lang === 'es') return { voice: e.voiceEs, pitch, rate }
  return { voice: EDGE_DEFAULTS[lang], pitch, rate }
}

async function playBytes(bytes: Uint8Array, mySeq: number, onDone?: () => void): Promise<void> {
  if (mySeq !== seq) return
  const file = new File(Paths.cache, `capri-voice-${mySeq % 4}.mp3`)
  try {
    if (file.exists) file.delete()
  } catch {}
  await file.write(bytes)
  if (mySeq !== seq) return
  await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'duckOthers', shouldPlayInBackground: true }).catch(() => undefined)
  player?.remove()
  const p = createAudioPlayer({ uri: file.uri })
  player = p
  playing = { done: onDone }
  const sub = p.addListener('playbackStatusUpdate', (st) => {
    if (st.didJustFinish) {
      sub.remove()
      if (player === p) {
        p.remove()
        player = null
      }
      const cb = playing?.done
      playing = null
      cb?.()
    }
  })
  p.play()
}

/** Says a line with her voice. onDone runs when it ends (or right away if there was nothing to say) */
export async function speakLine(text: string, fallbackLang: Lang, onDone?: () => void): Promise<void> {
  stopVoice()
  const mySeq = ++seq
  const lang = detectLang(text, fallbackLang)
  const source = voiceSource()
  const clean = speakable(text, source !== 'edge')
  if (!clean) return onDone?.()
  const attempts: (() => Promise<Uint8Array>)[] = []
  if (source === 'pc') attempts.push(async () => fromBase64((await link.speak(clean, lang)).data))
  if (share?.fish?.apiKey) attempts.push(() => viaFish(clean))
  attempts.push(() => edgeSynthesize(speakable(text, false), edgeVoiceFor(lang)))
  for (const attempt of attempts) {
    try {
      const bytes = await attempt()
      if (mySeq !== seq) return
      if (bytes.length > 200) return await playBytes(bytes, mySeq, onDone)
      console.warn(`[voice] engine ${attempts.indexOf(attempt) + 1}/${attempts.length} gave no audio`)
    } catch (err) {
      // next engine
      console.warn(`[voice] engine ${attempts.indexOf(attempt) + 1}/${attempts.length} (${source}) failed`, err)
    }
  }
  if (mySeq !== seq) return
  // Last resort: the phone's own voice
  console.warn("[voice] every engine failed: using the phone's own voice")
  Speech.speak(speakable(text, false), { language: LANG_LOCALES[lang], pitch: 1.12, rate: 1.02, onDone, onStopped: onDone, onError: () => onDone?.() })
}

export function stopVoice(): void {
  seq++
  try {
    player?.pause()
    player?.remove()
  } catch {}
  player = null
  const cb = playing?.done
  playing = null
  cb?.()
  Speech.stop()
}
