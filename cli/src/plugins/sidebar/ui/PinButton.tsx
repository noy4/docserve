import { ICON_PIN } from "../icons.js"
import type { PinModel } from "../pin-model.js"

export function PinButton({ model, page }: { model: PinModel; page: DocPage }) {
  const pinned = model.urls.value.has(page.url)
  const label = pinned ? "Unpin page" : "Pin page"
  return (
    <button
      type="button"
      className="docserve-sidebar__pin"
      aria-label={label}
      title={label}
      aria-pressed={pinned}
      onClick={() => model.toggle(page.url)}
      dangerouslySetInnerHTML={{ __html: ICON_PIN }}
    />
  )
}
