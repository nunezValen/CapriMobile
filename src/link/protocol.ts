/**
 * Capri Link: how the phone and Capri Desktop talk. The same file lives in both repos
 * (mobile-capri/src/link/protocol.ts and CapriDesktop/src/shared/phone-link.ts): change both together.
 *
 * Transport: a WebSocket to the PC on the local network (ws://<pc>:<port>/capri-link).
 * Security: each side has an X25519 key pair (tweetnacl box). The QR the PC shows carries its public
 * key and a one-time code, so the phone knows it's talking to that PC and the PC knows the phone saw
 * the QR. After the clear `hello` exchange every frame is a sealed box: nobody else on the Wi-Fi can
 * read or forge them.
 *
 *   phone -> pc  {t:'hello', v, pub, id}                       clear
 *   pc -> phone  {t:'hello', v, pub, name}                     clear
 *   both         {t:'box', n, b}                               sealed LinkMessage
 *
 * A phone the PC doesn't know yet must send `pair` (with the code) as its first sealed message.
 */

export const LINK_VERSION = 1
export const LINK_DEFAULT_PORT = 47615
export const LINK_PATH = '/capri-link'
/** How long a pairing code shown on the PC is valid */
export const PAIR_CODE_TTL_MS = 5 * 60 * 1000

export interface HelloFrame {
  t: 'hello'
  v: number
  /** base64 X25519 public key */
  pub: string
  /** phone -> pc: a stable id for the phone */
  id?: string
  /** pc -> phone: the PC's name */
  name?: string
}

export interface BoxFrame {
  t: 'box'
  /** base64 24-byte nonce */
  n: string
  /** base64 sealed JSON of a LinkMessage */
  b: string
}

export type Frame = HelloFrame | BoxFrame

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** What the phone asks the PC */
export type PhoneMessage =
  | { type: 'pair'; code: string; deviceName: string; platform: string }
  /** Run a completion on the PC's brain (Ollama or her cloud model). The phone sends the whole prompt */
  | { type: 'chat'; id: string; messages: ChatTurn[]; json?: boolean }
  /** Capri jumps to the PC and does this there with all her desktop tools, then comes back */
  | { type: 'task'; id: string; text: string; lang: string }
  | { type: 'ping' }
  /** Forget this phone */
  | { type: 'unpair' }

/** What the PC answers or pushes */
export type PcMessage =
  | { type: 'paired'; pcName: string }
  | { type: 'welcome'; pcName: string; userName?: string; lang?: string }
  | { type: 'chat.reply'; id: string; text: string }
  /** She arrived on the PC and is working on it */
  | { type: 'task.started'; id: string }
  /** What she said or did along the way on the PC */
  | { type: 'task.progress'; id: string; text?: string; tool?: string }
  /** Done: back to the phone with what happened */
  | { type: 'task.done'; id: string; ok: boolean; text: string }
  | { type: 'pong' }
  | { type: 'error'; code: LinkErrorCode; id?: string; detail?: string }

export type LinkErrorCode =
  | 'not-paired'
  | 'bad-code'
  | 'code-expired'
  | 'too-many-tries'
  | 'busy'
  | 'brain'
  | 'bad-message'
  | 'version'

export type LinkMessage = PhoneMessage | PcMessage

/** What the QR on the PC encodes */
export interface PairInvite {
  v: number
  /** Every LAN address of the PC: the phone tries each */
  hosts: string[]
  port: number
  /** base64 PC public key */
  key: string
  code: string
  name: string
}

const INVITE_SCHEME = 'capri-link://pair'

// Hand-rolled query string: React Native's URLSearchParams isn't complete on every version
function toQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
}

function fromQuery(query: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of query.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const k = eq < 0 ? part : part.slice(0, eq)
    const v = eq < 0 ? '' : part.slice(eq + 1)
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '))
    } catch {
      // a broken escape: that field is just missing
    }
  }
  return out
}

export function encodeInvite(inv: PairInvite): string {
  return `${INVITE_SCHEME}?${toQuery({ v: String(inv.v), h: inv.hosts.join(','), p: String(inv.port), k: inv.key, c: inv.code, n: inv.name })}`
}

export function decodeInvite(text: string): PairInvite | null {
  const raw = text.trim()
  if (!raw.startsWith(INVITE_SCHEME + '?')) return null
  const q = fromQuery(raw.slice(INVITE_SCHEME.length + 1))
  const hosts = (q.h || '').split(',').map((h) => h.trim()).filter(Boolean)
  const port = Number(q.p)
  const key = q.k || ''
  const code = q.c || ''
  if (!hosts.length || !Number.isInteger(port) || port <= 0 || port > 65535 || !key || !/^\d{6}$/.test(code)) return null
  return { v: Number(q.v) || 1, hosts, port, key, code, name: q.n || 'PC' }
}
