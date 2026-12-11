import { computed, signal } from "@preact/signals-react"
import type { Signal } from "@preact/signals-react"

export class PinModel {
  readonly urls = signal<Set<string>>(new Set())
  readonly pages: Signal<DocPage[]>

  constructor(pages: Signal<DocPage[]>) {
    this.pages = computed(() => pages.value.filter(page => this.urls.value.has(page.url)))
  }

  toggle(url: string): void {
    const urls = new Set(this.urls.value)
    if (urls.has(url)) urls.delete(url)
    else urls.add(url)
    this.urls.value = urls
  }
}
