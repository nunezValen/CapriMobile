/**
 * Her brain inside the phone: a small model that runs offline (llama.cpp through llama.rn). The user
 * picks one from the list (Gemma 3 1B by default) or pastes a .gguf link, and it's downloaded once.
 */
import { Directory, File, Paths } from 'expo-file-system'
import type { LlamaContext } from 'llama.rn'
import type { ChatTurn } from '../link/protocol'

export interface LocalModel {
  id: string
  name: string
  /** Shown as "~800 MB" */
  sizeMb: number
  url: string
  /** For the list: who it's for */
  note: 'recommended' | 'tiny' | 'better' | 'alt' | 'custom'
}

export const LOCAL_MODELS: LocalModel[] = [
  { id: 'gemma-3-1b', name: 'Gemma 3 1B', sizeMb: 806, url: 'https://huggingface.co/unsloth/gemma-3-1b-it-GGUF/resolve/main/gemma-3-1b-it-Q4_K_M.gguf', note: 'recommended' },
  { id: 'gemma-3-270m', name: 'Gemma 3 270M', sizeMb: 292, url: 'https://huggingface.co/unsloth/gemma-3-270m-it-GGUF/resolve/main/gemma-3-270m-it-Q8_0.gguf', note: 'tiny' },
  { id: 'gemma-3-4b', name: 'Gemma 3 4B', sizeMb: 2490, url: 'https://huggingface.co/unsloth/gemma-3-4b-it-GGUF/resolve/main/gemma-3-4b-it-Q4_K_M.gguf', note: 'better' },
  { id: 'qwen-2.5-1.5b', name: 'Qwen 2.5 1.5B', sizeMb: 986, url: 'https://huggingface.co/bartowski/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf', note: 'alt' }
]

const dir = (): Directory => new Directory(Paths.document, 'models')

const fileName = (url: string): string => decodeURIComponent(url.split('?')[0].split('/').pop() || 'model.gguf').replace(/[^\w.-]/g, '_')

export function modelFile(url: string): File {
  return new File(dir(), fileName(url))
}

export function isDownloaded(url: string): boolean {
  try {
    const f = modelFile(url)
    return f.exists && (f.size ?? 0) > 1_000_000
  } catch {
    return false
  }
}

/** A custom .gguf link: shown in the list once added */
export function customModel(url: string): LocalModel {
  return { id: `custom:${url}`, name: fileName(url).replace(/\.gguf$/i, ''), sizeMb: 0, url, note: 'custom' }
}

export function findModel(id: string): LocalModel | null {
  if (id.startsWith('custom:')) return customModel(id.slice(7))
  return LOCAL_MODELS.find((m) => m.id === id) || null
}

let downloading: { url: string; abort: AbortController } | null = null

/** Downloads a model (once). onProgress gets 0..1 */
export async function downloadModel(m: LocalModel, onProgress: (p: number) => void): Promise<void> {
  const d = dir()
  if (!d.exists) d.create({ intermediates: true })
  const target = modelFile(m.url)
  const partial = new File(d, `${fileName(m.url)}.part`)
  try {
    if (partial.exists) partial.delete()
  } catch {}
  const abort = new AbortController()
  downloading = { url: m.url, abort }
  try {
    await File.downloadFileAsync(m.url, partial, {
      signal: abort.signal,
      onProgress: ({ bytesWritten, totalBytes }) => onProgress(totalBytes > 0 ? bytesWritten / totalBytes : 0)
    })
    if (target.exists) target.delete()
    partial.move(target)
  } finally {
    downloading = null
  }
}

export function cancelDownload(): void {
  downloading?.abort.abort()
}

export async function deleteModel(m: LocalModel): Promise<void> {
  if (loaded?.url === m.url) await unloadModel()
  const f = modelFile(m.url)
  if (f.exists) f.delete()
}

let loaded: { url: string; ctx: LlamaContext } | null = null
let loading: Promise<LlamaContext> | null = null

async function context(m: LocalModel): Promise<LlamaContext> {
  if (loaded?.url === m.url) return loaded.ctx
  if (loading) return loading
  loading = (async () => {
    await unloadModel()
    // Loaded only when first used: the native library stays out of the way otherwise
    const { initLlama } = await import('llama.rn')
    const ctx = await initLlama({ model: modelFile(m.url).uri.replace(/^file:\/\//, ''), n_ctx: 4096, n_gpu_layers: 0, use_mlock: false })
    loaded = { url: m.url, ctx }
    return ctx
  })()
  try {
    return await loading
  } finally {
    loading = null
  }
}

export async function unloadModel(): Promise<void> {
  const ctx = loaded?.ctx
  loaded = null
  if (ctx) await ctx.release().catch(() => undefined)
}

/** One answer from the local model (JSON when the agent asks for it) */
export async function localChat(m: LocalModel, messages: ChatTurn[], json: boolean): Promise<string> {
  const ctx = await context(m)
  const res = await ctx.completion({
    messages,
    n_predict: 320,
    temperature: 0.7,
    top_p: 0.9,
    jinja: true,
    ...(json ? { response_format: { type: 'json_object' as const } } : {})
  })
  return (res.content || res.text || '').trim()
}
