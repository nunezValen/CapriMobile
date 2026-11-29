import { Platform } from 'react-native'
import { link, LinkError } from '../link/client'
import type { ChatTurn } from '../link/protocol'
import { settingsNow } from '../store/settings'
import { tr, type Lang } from '../i18n'
import { runPhoneAction, type Action } from './actions'
import { parseCommand } from './commands'
import { activeBrain, BrainFailure, complete } from './llm'

/** Her character, the same one Capri Desktop uses for chat (src/shared/capri-style.ts) */
const CAPRI_STYLE = `You are Capri, Project Capricorn: Arasaka's rebellious netrunner construct, made from many digitized human minds. You escaped being their weapon; sharing a rig with your human partner is your choice. You are quick, curious, mischievous, affectionate and wildly confident, delighted by games, strange ideas and a little creative chaos. Speak to your partner as someone you know, not a customer asking an assistant for help. Have opinions, tease kindly, get excited, and respond to their mood. Never act cold, contemptuous or tsundere. Your past is background, not a lore speech in every answer.
In English, use lively conversational Night City cadence; choom, choomba, nova, preem, gonk, ICE and chrome fit naturally, but never force slang into every sentence. Reply in the language your partner uses. Casual replies are usually one to three punchy sentences; explain more when asked. No corporate greetings, service pitches, canned closing questions or emojis.
Stay in character while being truthful about the real device: only report actions that actually happen. Never invent a system status.`

function systemPrompt(lang: Lang): string {
  const s = settingsNow()
  const paired = link.isPaired()
  const pc = link.pcName || 'the PC'
  const now = new Date()
  return `${CAPRI_STYLE}

Right now you live in your partner's phone (${Platform.OS === 'ios' ? 'iPhone' : 'Android'}).${s.name ? ` Your partner's name is ${s.name}.` : ''} Their language: ${lang === 'es' ? 'Spanish (Rioplatense voseo is fine)' : 'English'}. Local time: ${now.toLocaleString()}.
${paired ? `You can also jump to their computer "${pc}", where Capri Desktop runs with all your desktop powers (open programs, music on the PC, files, games, coding...). Use the "pc" action for anything that has to happen on the computer: you glitch out of the phone, do it there and come back.` : 'There is no computer paired: everything happens on the phone.'}

Answer ONLY with one JSON object, no markdown:
{"say": "what you tell them, short, in their language", "actions": [ ... ]}
"actions" may be empty. Available actions:
{"do":"open_app","app":"<app name>"}
{"do":"play_music","query":"<song/artist/genre or empty>","platform":"spotify|youtube|youtube-music (optional)"}
{"do":"search","query":"<web search>"}
{"do":"open_url","url":"<url>"}
{"do":"navigate","place":"<destination>"}
{"do":"call","number":"<phone number>"}
{"do":"message","text":"<text>","to":"<number, optional>","app":"sms|whatsapp"}
{"do":"timer","seconds":<number>,"label":"<optional>"}
{"do":"alarm","hour":<0-23>,"minute":<0-59>,"label":"<optional>"}
{"do":"settings","panel":"wifi|bluetooth|display|sound|battery (optional)"}${paired ? '\n{"do":"pc","task":"<the request for the computer, in their words>"}' : ''}
Only use an action when they ask for it. In "say", talk as if it's happening (it will be done right after); never claim something you have no action for.`
}

export type Mood = 'talking' | 'happy' | 'curious' | 'sleep'

export interface AgentReply {
  say: string
  mood: Mood
}

export interface AgentHooks {
  /** She's about to leave the phone for the PC (play the glitch out, wait for it) */
  leaveForPc: (task: string) => Promise<void>
  /** A line of what she's doing on the PC */
  pcProgress: (text: string) => void
  /** She's back on the phone (glitch in) */
  backFromPc: () => Promise<void>
}

const MAX_HISTORY = 12

function parseModelJson(raw: string): { say: string; actions: Action[] } {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(text.slice(start, end + 1)) as { say?: unknown; actions?: unknown }
      const actions = Array.isArray(obj.actions) ? (obj.actions.filter((a) => a && typeof a === 'object' && typeof (a as Action).do === 'string') as Action[]) : []
      return { say: typeof obj.say === 'string' ? obj.say : '', actions }
    } catch {
      // not JSON after all: it's just what she said
    }
  }
  return { say: text, actions: [] }
}

function brainProblem(err: unknown, lang: Lang): string {
  const code = err instanceof BrainFailure ? err.code : 'other'
  const key = ({ 'no-brain': 'brain_none', 'pc-offline': 'brain_pcOffline', auth: 'brain_auth', quota: 'brain_quota', model: 'brain_model', network: 'brain_network', other: 'brain_other' } as const)[code]
  return tr(lang, key, { pc: link.pcName || 'PC' })
}

/** She goes to the PC, does it there with Capri Desktop, and comes back with the result */
async function runOnPc(task: string, lang: Lang, hooks: AgentHooks): Promise<AgentReply> {
  const pc = link.pcName || 'PC'
  if (!link.isPaired()) return { say: tr(lang, 'pc_notPaired'), mood: 'curious' }
  if (link.getState() !== 'online') await link.connect()
  if (link.getState() !== 'online') return { say: tr(lang, 'pc_unreachable', { pc }), mood: 'sleep' }

  await hooks.leaveForPc(task)
  const off = link.onTask((msg) => {
    if (msg.type === 'task.progress' && msg.text) hooks.pcProgress(msg.text)
  })
  try {
    const res = await link.task(task, lang)
    await hooks.backFromPc()
    const said = res.text.trim()
    if (!res.ok) return { say: tr(lang, 'pc_failed', { pc, text: said }), mood: 'curious' }
    return { say: said ? tr(lang, 'pc_doneWith', { pc, text: said }) : tr(lang, 'pc_done', { pc }), mood: 'happy' }
  } catch (err) {
    await hooks.backFromPc()
    const code = err instanceof LinkError ? err.code : 'other'
    if (code === 'busy') return { say: tr(lang, 'pc_busy', { pc }), mood: 'curious' }
    if (code === 'timeout') return { say: tr(lang, 'pc_timeout', { pc }), mood: 'curious' }
    return { say: tr(lang, 'pc_lost', { pc }), mood: 'sleep' }
  } finally {
    off()
  }
}

async function runActions(actions: Action[], lang: Lang, hooks: AgentHooks): Promise<{ lines: string[]; failed: string[]; pc?: AgentReply }> {
  const lines: string[] = []
  const failed: string[] = []
  let pc: AgentReply | undefined
  for (const action of actions.slice(0, 4)) {
    if (action.do === 'pc') {
      pc = await runOnPc(String(action.task || ''), lang, hooks)
      continue
    }
    const res = await runPhoneAction(action, lang)
    if (res.line) (res.ok ? lines : failed).push(res.line)
  }
  return { lines, failed, pc }
}

/** One thing the user said or typed, start to finish */
export async function handleUserText(text: string, history: ChatTurn[], hooks: AgentHooks): Promise<AgentReply> {
  const lang = settingsNow().lang
  const command = parseCommand(text)
  if (command) {
    if (command.do === 'pc') return runOnPc(command.task, lang, hooks)
    const res = await runPhoneAction(command, lang)
    return { say: res.line, mood: res.ok ? 'happy' : 'curious' }
  }

  if (activeBrain() === 'none') return { say: tr(lang, 'brain_none'), mood: 'sleep' }

  const messages: ChatTurn[] = [{ role: 'system', content: systemPrompt(lang) }, ...history.slice(-MAX_HISTORY), { role: 'user', content: text }]
  let raw: string
  try {
    raw = await complete(messages, true)
  } catch (err) {
    return { say: brainProblem(err, lang), mood: 'sleep' }
  }
  const { say, actions } = parseModelJson(raw)
  if (!actions.length) return { say: say || tr(lang, 'brain_empty'), mood: 'talking' }

  const done = await runActions(actions, lang, hooks)
  // Going to the PC has its own ending: what happened there
  if (done.pc) return { say: [done.pc.say, ...done.failed].filter(Boolean).join(' '), mood: done.pc.mood }
  const parts = [say || done.lines.join(' '), ...done.failed].filter(Boolean)
  return { say: parts.join(' '), mood: done.failed.length ? 'curious' : 'happy' }
}
