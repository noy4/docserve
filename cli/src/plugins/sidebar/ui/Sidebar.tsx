import { useEffect, useLayoutEffect } from "react"
import type { ComponentProps, CSSProperties } from "react"
import { PageList } from "./PageList.js"
import { PreviewModel } from "#shared/client/preview-model.js"
import { SidebarHeader } from "./SidebarHeader.js"
import { TreeList } from "./TreeList.js"
import { useModel } from "#shared/client/use-model.js"
import type { SidebarModel } from "../model.js"
import { ICON_CHEVRON } from "../icons.js"

export interface SidebarProps {
  model: SidebarModel
}

export function Sidebar({ model }: SidebarProps) {
  const docs = model.docs
  const previews = useModel(() => new PreviewModel())
  const pages = model.pages.value
  const status = model.status.value
  const view = model.view.value
  const grouping = model.grouping.value
  const open = model.open.value
  const pagesOpen = model.pagesOpen.value
  const resizer = model.resizer
  const resizing = resizer.resizing.value
  const width = `min(${resizer.width.value}px, 86vw)`

  const style = {
    width,
    ...(docs && { "--docserve-sidebar-hue": String(docs.hue) }),
  } as CSSProperties

  useLayoutEffect(() => {
    if (!open) return
    const html = document.documentElement
    html.style.setProperty("--docserve-panel-left", width)
    html.toggleAttribute("data-docserve-panel-left", true)

    return () => {
      html.style.removeProperty("--docserve-panel-left")
      html.toggleAttribute("data-docserve-panel-left", false)
    }
  }, [open, width])

  useEffect(() => {
    if (!open || !pagesOpen) return
    previews.element?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" })
  }, [open, pagesOpen, pages, view, grouping])

  return (
    <SidebarRoot
      data-open={open ? "" : undefined}
      data-view={view}
      data-grouping={grouping}
      data-resizing={resizing ? "" : undefined}
      aria-label={docs?.name || "Pages"}
      style={style}
    >
      <SidebarHeader model={model} />
      <SidebarSection aria-label="Pages">
        <SidebarSectionTrigger open={pagesOpen} onClick={model.togglePages}>Pages</SidebarSectionTrigger>
        {pagesOpen && (
          <SidebarSectionContent aria-label="Pages" ref={previews.setRoot}>
            {status === "error"
              ? (
                <SidebarEmpty>
                  <p>Could not load pages</p>
                  <SidebarRetry onClick={() => model.load({ force: true })}>
                    Retry
                  </SidebarRetry>
                </SidebarEmpty>
              )
              : status === "loading" && !pages.length
                ? <SidebarEmpty>Loading…</SidebarEmpty>
                : pages.length
                  ? view === "tree"
                    ? <TreeList model={model.tree} currentPage={model.currentPage} />
                    : <PageList model={model} previews={previews} />
                  : <SidebarEmpty>No pages</SidebarEmpty>}
          </SidebarSectionContent>
        )}
      </SidebarSection>
      <SidebarResize
        onPointerDown={resizer.start}
        onPointerMove={resizer.move}
        onPointerUp={resizer.stop}
        onPointerCancel={resizer.stop}
        onLostPointerCapture={resizer.end}
      />
    </SidebarRoot>
  )
}

function SidebarRoot(props: ComponentProps<"aside">) {
  return <aside className="docserve-panel docserve-sidebar" data-side="left" {...props} />
}

function SidebarSection(props: ComponentProps<"section">) {
  return <section className="docserve-sidebar__section" {...props} />
}

function SidebarSectionTrigger({ open, children, ...props }: ComponentProps<"button"> & { open: boolean }) {
  return (
    <button type="button" className="docserve-sidebar__section-toggle" aria-expanded={open} {...props}>
      <span className="docserve-sidebar__section-chevron" data-open={open ? "" : undefined} dangerouslySetInnerHTML={{ __html: ICON_CHEVRON }} />
      {children}
    </button>
  )
}

function SidebarSectionContent(props: ComponentProps<"nav">) {
  return <nav className="docserve-sidebar__list" {...props} />
}

function SidebarResize(props: ComponentProps<"div">) {
  return (
    <div
      className="docserve-sidebar__resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      {...props}
    />
  )
}

function SidebarEmpty(props: ComponentProps<"div">) {
  return <div className="docserve-sidebar__empty" {...props} />
}

function SidebarRetry(props: ComponentProps<"button">) {
  return <button type="button" className="docserve-sidebar__retry" {...props} />
}
