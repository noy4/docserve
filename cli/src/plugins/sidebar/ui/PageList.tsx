import { useCallback, useState } from "react"
import type { ComponentProps } from "react"
import { cn } from "cn"
import { decoded, displayDate } from "../../../widget/lib/dom.js"
import { groupByFolder, groupByMonth } from "../grouping.js"
import type { PreviewModel } from "#shared/client/preview-model.js"
import type { SidebarModel, SidebarView } from "../model.js"
import { PinButton } from "./PinButton.js"

export interface PageListProps {
  model: SidebarModel
}

export function PageList({ model }: PageListProps) {
  const pages = model.pages.value
  const view = model.view.value
  const grouping = model.grouping.value

  if (grouping === "none")
    return pages.map((page) => (
      <PageItem
        key={itemKey(page, view)}
        page={page}
        view={view}
        model={model}
      />
    ))

  const groups = grouping === "folder" ? groupByFolder(pages) : groupByMonth(pages)

  return groups.map((group) => {
    const id = groupHeadingId(grouping, group.key)
    const label = grouping === "folder" ? decoded(group.key) || "/" : group.label

    return (
      <section key={group.key || "root"} className="docserve-sidebar__group" aria-labelledby={id}>
        <h2 className="docserve-sidebar__group-head" id={id}>
          <span>{label}</span>
          <span className="docserve-sidebar__group-count">{group.pages.length}</span>
        </h2>
        <div className="docserve-sidebar__group-body">
          {group.pages.map((page) => (
            <PageItem
              key={itemKey(page, view)}
              page={page}
              view={view}
              model={model}
            />
          ))}
        </div>
      </section>
    )
  })
}

interface PageItemProps {
  model: SidebarModel
  page: DocPage
  view: SidebarView
}

function PageItem({ model, page, view }: PageItemProps) {
  const active = model.isActive(page)

  return (
    <SidebarPage className={view === "gallery" ? "docserve-sidebar__page-wrap--card" : undefined}>
      {view === "gallery"
        ? <GalleryCard page={page} active={active} preview={model.preview} />
        : <ListRow page={page} active={active} />}
      <PinButton model={model.pin} page={page} />
    </SidebarPage>
  )
}

export function SidebarPage({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("docserve-sidebar__page-wrap", className)} {...props} />
}

function itemKey(page: DocPage, view: SidebarView): string {
  return view === "gallery" ? pageKey(page) : page.url
}

function groupHeadingId(grouping: string, key: string): string {
  const name = key ? key.replace(/[^\w.-]+/g, "-") : grouping === "folder" ? "root" : "undated"
  return `docserve-sidebar-group-${grouping}-${name}`
}

function pageKey(page: DocPage): string {
  return `${page.url}:${page.modified ?? page.created}`
}

export function ListRow({ page, active }: { page: DocPage; active: boolean }) {
  const date = displayDate(page.created)

  return (
    <a
      className="docserve-sidebar__item"
      href={page.url}
      title={date ? `${page.title} — ${date}` : page.title}
      aria-current={active ? "page" : undefined}
    >
      <span className="docserve-sidebar__title">
        <Favicon src={page.favicon} />
        <span>{pageLabel(page)}</span>
      </span>
    </a>
  )
}

function GalleryCard({ page, active, preview }: { page: DocPage; active: boolean; preview?: PreviewModel }) {
  const label = pageLabel(page)
  const setThumb = useCallback((element: HTMLDivElement | null) => preview?.watch(element), [preview])

  return (
    <a
      className="docserve-sidebar__card"
      href={page.url}
      title={page.title}
      aria-current={active ? "page" : undefined}
    >
      <div className="docserve-sidebar__thumb" ref={setThumb}>
        <iframe tabIndex={-1} title={label} data-src={page.url} />
      </div>
      <div className="docserve-sidebar__meta">
        <div className="docserve-sidebar__card-title">
          <Favicon src={page.favicon} />
          <span>{label}</span>
        </div>
        <div className="docserve-sidebar__card-date">{displayDate(page.created)}</div>
      </div>
    </a>
  )
}

export function Favicon({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null

  return (
    <img
      className="docserve-sidebar__favicon"
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}

function pageLabel(page: DocPage): string {
  return page.title || decoded(page.url)
}
