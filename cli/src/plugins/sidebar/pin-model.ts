import { computed, signal } from "@preact/signals-react"
import type { Signal } from "@preact/signals-react"
import { callServer } from "../../widget/api/rpc-client.js"

export class PinModel {
  readonly urls = signal<Set<string>>(new Set())
  readonly pages: Signal<DocPage[]>
  readonly error = signal(false)
  #pending: Promise<void> = Promise.resolve()
  #initialChanges = new Map<string, boolean>()
  #loaded = false
  #generation = 0

  constructor(pages: Signal<DocPage[]>) {
    this.pages = computed(() => pages.value.filter(page => this.urls.value.has(page.url)))
  }

  subscribe(): () => void {
    const generation = ++this.#generation
    this.#loaded = false
    this.#initialChanges.clear()
    this.#pending = this.#pending.then(() => this.#load(generation))
    return () => { this.#generation++ }
  }

  async #load(generation: number): Promise<void> {
    try {
      const urls = await callServer("docserve:pins:list")
      if (!Array.isArray(urls) || urls.some(url => typeof url !== "string")) throw new Error("Invalid pins")
      if (generation !== this.#generation) return
      const merged = new Set<string>(urls)
      for (const [url, pinned] of this.#initialChanges) {
        if (pinned) merged.add(url)
        else merged.delete(url)
      }
      this.urls.value = merged
      this.error.value = false
    } catch {
      if (generation === this.#generation) this.error.value = true
    } finally {
      if (generation === this.#generation) {
        this.#loaded = true
        this.#initialChanges.clear()
      }
    }
  }

  toggle(url: string): void {
    const urls = new Set(this.urls.value)
    const pinned = !urls.has(url)
    if (!pinned) urls.delete(url)
    else urls.add(url)
    this.urls.value = urls
    if (!this.#loaded) this.#initialChanges.set(url, pinned)
    this.#pending = this.#pending.then(async () => {
      try {
        await callServer("docserve:pins:set", [url, pinned])
        this.error.value = false
      } catch {
        this.error.value = true
      }
    })
  }
}
