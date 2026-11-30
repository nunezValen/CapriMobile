import type { Presence } from '../link/protocol'

/**
 * Where Capri lives right now: on the phone or on the paired PC, never both. Capri Desktop keeps the
 * truth and tells the phone when it connects; moving is asked for out loud ("go to my PC", "come back").
 */
let current: Presence = 'phone'
const listeners = new Set<(p: Presence) => void>()

export const getPresence = (): Presence => current

export function setPresence(next: Presence): void {
  if (next === current) return
  current = next
  listeners.forEach((fn) => fn(next))
}

export function onPresenceChange(fn: (p: Presence) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
