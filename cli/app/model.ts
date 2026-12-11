import { signal } from "@preact/signals-react"
import { PreviewModel } from "#shared/client/preview-model.js"
import { connectLive } from "../src/widget/api/live.js"
import { callServer } from "../src/widget/api/rpc-client.js"
import { PinModel } from "../src/plugins/sidebar/pin-model.js"

export type GalleryStatus = "loading" | "ready" | "error"

const SERVERS_REFRESH_MS = 5000

export class GalleryModel {
  readonly pages = signal<DocPage[]>([])
  readonly pin = new PinModel(this.pages)
  readonly preview = new PreviewModel({ max: 3, rootMargin: "400px", scope: "viewport" })
  readonly status = signal<GalleryStatus>("loading")
  readonly servers = signal<DocServer[]>([])
  readonly docs = readDocsInfo()
  readonly serversOpen = signal(false)

  #inflight = new Map<string, AbortController>()
  #serversTimer: ReturnType<typeof setInterval> | null = null

  subscribe(): () => void {
    const disposers = [
      this.pin.subscribe(),
      this.preview.subscribe(),
      this.#syncLive(),
      this.#refreshServersWhenVisible(),
      this.#loadInitialData(),
    ]
    return () => {
      disposers.reverse().forEach(fn => fn())
    }
  }

  #syncLive(): () => void {
    const live = connectLive({
      onOpen: () => {
        this.load({ force: true })
        this.loadServers({ force: true })
      },
      onMessage: (message) => this.#onMessage(message),
    })
    return () => live.close()
  }

  #refreshServersWhenVisible(): () => void {
    const onVisibility = () => {
      if (!document.hidden && this.serversOpen.value) this.loadServers({ force: true })
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }

  #loadInitialData(): () => void {
    this.load()
    this.loadServers()
    return () => {
      for (const [, controller] of this.#inflight) controller.abort()
      this.#inflight.clear()
      this.#stopServersPoll()
    }
  }

  /** Open/close the Running menu; polling only runs while it is open. */
  setServersOpen(open: boolean): void {
    if (this.serversOpen.value === open) return
    this.serversOpen.value = open
    if (open) {
      this.loadServers({ force: true })
      this.#startServersPoll()
    } else {
      this.#stopServersPoll()
    }
  }

  async load({ force = false }: { force?: boolean } = {}): Promise<void> {
    if (!this.pages.value.length) this.status.value = "loading"

    const signal = this.#start("pages")

    try {
      const result = await callServer("docserve:pages:list", force ? [{ force: true }] : [], { signal })
      this.pages.value = Array.isArray(result) ? (result as DocPage[]) : []
      this.status.value = "ready"
    } catch {
      if (signal.aborted) return
      this.status.value = "error"
    }
  }

  async loadServers({ force = false }: { force?: boolean } = {}): Promise<void> {
    const signal = this.#start("servers")

    try {
      const result = await callServer("docserve:servers:list", force ? [true] : [], { signal })
      this.servers.value = Array.isArray(result) ? (result as DocServer[]) : []
    } catch { }
  }

  /**
   * Abort the in-flight request registered under `key` and start a new one.
   * @returns the new request's signal
   */
  #start(key: string): AbortSignal {
    this.#inflight.get(key)?.abort()
    const controller = new AbortController()
    this.#inflight.set(key, controller)
    return controller.signal
  }

  #startServersPoll(): void {
    if (this.#serversTimer) return
    this.#serversTimer = setInterval(() => this.loadServers({ force: true }), SERVERS_REFRESH_MS)
  }

  #stopServersPoll(): void {
    if (!this.#serversTimer) return
    clearInterval(this.#serversTimer)
    this.#serversTimer = null
  }

  #onMessage(message: LiveMessage): void {
    if (message.type !== "change") return
    if (message.templateChanged) {
      location.reload()
      return
    }
    if (message.contentSetChanged || message.pages.length) this.load({ force: true })
  }
}
/** Folder identity written into the shell's `#app` dataset by the server. */
function readDocsInfo(): DocsInfo | undefined {
  const host = document.getElementById("app")
  if (!host) return undefined
  const name = host.dataset.docsName || ""
  const path = host.dataset.docsPath || ""
  if (!name && !path) return undefined
  const hue = Number(host.dataset.docsHue)
  return { name: name || path, path: path || name, hue: Number.isFinite(hue) ? hue : 0 }
}
