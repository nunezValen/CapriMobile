import * as Speech from 'expo-speech'
import type { Lang } from '../i18n'

/** The phone's own text-to-speech, with the best female-sounding voice it has for the language */
const chosen: Partial<Record<Lang, string | null>> = {}

const LOCALES: Record<Lang, string[]> = { es: ['es-AR', 'es-US', 'es-MX', 'es-419', 'es-ES', 'es'], en: ['en-US', 'en-GB', 'en'] }
const FEMALE_HINT = /female|woman|mujer|f\d|#female|paulina|monica|mónica|samantha|karen|moira|tessa|victoria|helena|laura|sabina|-x-.*f|esc|eea|sfb|sfc/i

async function pickVoice(lang: Lang): Promise<string | null> {
  if (lang in chosen) return chosen[lang] ?? null
  try {
    const voices = await Speech.getAvailableVoicesAsync()
    const prefs = LOCALES[lang]
    const inLang = voices.filter((v) => prefs.some((p) => v.language?.toLowerCase().startsWith(p.toLowerCase())))
    inLang.sort((a, b) => {
      const loc = (v: Speech.Voice) => prefs.findIndex((p) => v.language?.toLowerCase().startsWith(p.toLowerCase()))
      const score = (v: Speech.Voice) =>
        (FEMALE_HINT.test(`${v.name} ${v.identifier}`) ? 0 : 10) + (v.quality === Speech.VoiceQuality.Enhanced ? 0 : 3) + loc(v)
      return score(a) - score(b)
    })
    chosen[lang] = inLang[0]?.identifier ?? null
  } catch {
    chosen[lang] = null
  }
  return chosen[lang] ?? null
}

/** Strips what shouldn't be read aloud (stage directions, emoji-ish symbols) */
function speakable(text: string): string {
  return text
    .replace(/\*[^*]+\*/g, '')
    .replace(/\[[^\]]+\]/g, '')
    .replace(/[^\p{L}\p{N}\p{P}\s]/gu, '')
    .trim()
}

export async function speak(text: string, lang: Lang, onDone?: () => void): Promise<void> {
  const line = speakable(text)
  if (!line) return onDone?.()
  Speech.stop()
  const voice = await pickVoice(lang)
  Speech.speak(line.slice(0, Speech.maxSpeechInputLength || 3900), {
    language: LOCALES[lang][0],
    voice: voice ?? undefined,
    pitch: 1.12,
    rate: 1.02,
    onDone,
    onStopped: onDone,
    onError: () => onDone?.()
  })
}

export function stopSpeaking(): void {
  Speech.stop()
}
