import type { ComponentProps, CSSProperties } from "react"
import { cn } from "cn"
import { ListRow, PageList, SidebarPage } from "./PageList.js"
import { PinButton } from "./PinButton.js"
import { SidebarHeader, SidebarPagesControls } from "./SidebarHeader.js"
import { TreeList } from "./TreeList.js"
import { useModel } from "#shared/client/use-model.js"
import type { SidebarModel } from "../model.js"
import { ICON_CHEVRON } from "../icons.js"

export interface SidebarProps {
  model: SidebarModel
}

export function Sidebar({ model: _model }: SidebarProps) {
  const model = useModel(() => _model)
  const docs = model.docs
  const preview = model.preview
  const pages = model.pages.value
  const pinnedPages = model.pin.pages.value
  const pinnedOpen = model.pinnedOpen.value
  const status = model.status.value
  const view = model.view.value
  const grouping = model.grouping.value
  const open = model.open.value
  const pagesOpen = model.pagesOpen.value
  const resizer = model.resizer
  const resizing = resizer.resizing.value
  const width = model.width.value

  const style = {
    width,
    ...(docs && { "--docserve-sidebar-hue": String(docs.hue) }),
  } as CSSProperties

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
      {model.pin.error.value && (
        <SidebarMessage role="alert">Could not load or save pinned pages.</SidebarMessage>
      )}
      {pinnedPages.length > 0 && (
        <SidebarPinnedSection aria-label="Pinned">
          <SidebarSectionTrigger open={pinnedOpen} onClick={model.togglePinned}>
            Pinned
          </SidebarSectionTrigger>
          {pinnedOpen && (
            <SidebarPinnedSectionContent aria-label="Pinned">
              {pinnedPages.map(page => (
                <SidebarPage key={page.url}>
                  <ListRow page={page} active={model.isActive(page)} />
                  <PinButton model={model.pin} page={page} />
                </SidebarPage>
              ))}
            </SidebarPinnedSectionContent>
          )}
        </SidebarPinnedSection>
      )}

      <SidebarSection aria-label="Pages">
        <SidebarSectionHead>
          <SidebarSectionTrigger open={pagesOpen} onClick={model.togglePages}>
            Pages
          </SidebarSectionTrigger>
          {pagesOpen && <SidebarPagesControls model={model} />}
        </SidebarSectionHead>
        {pagesOpen && (
          <SidebarSectionContent aria-label="Pages" ref={preview.setRoot}>
            {status === "error"
              ? (
                <SidebarMessage>
                  <p>Could not load pages</p>
                  <SidebarRetry onClick={() => model.load({ force: true })}>
                    Retry
                  </SidebarRetry>
                </SidebarMessage>
              )
              : status === "loading" && !pages.length
                ? <SidebarMessage>Loading…</SidebarMessage>
                : pages.length
                  ? view === "tree"
                    ? <TreeList model={model.tree} isActive={model.isActive} pin={model.pin} />
                    : <PageList model={model} />
                  : <SidebarMessage>No pages</SidebarMessage>}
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

function SidebarSection({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("docserve-sidebar__section", className)} {...props} />
}

function SidebarPinnedSection(props: ComponentProps<typeof SidebarSection>) {
  return <SidebarSection className="docserve-sidebar__section--pinned" {...props} />
}

function SidebarSectionHead(props: ComponentProps<"div">) {
  return <div className="docserve-sidebar__section-head" {...props} />
}

function SidebarSectionTrigger({ open, children, ...props }: ComponentProps<"button"> & { open: boolean }) {
  return (
    <button type="button" className="docserve-sidebar__section-toggle" aria-expanded={open} {...props}>
      <span className="docserve-sidebar__section-chevron" data-open={open ? "" : undefined} dangerouslySetInnerHTML={{ __html: ICON_CHEVRON }} />
      {children}
    </button>
  )
}

function SidebarSectionContent({ className, ...props }: ComponentProps<"nav">) {
  return <nav className={cn("docserve-sidebar__list", className)} {...props} />
}

function SidebarPinnedSectionContent(props: ComponentProps<typeof SidebarSectionContent>) {
  return <SidebarSectionContent className="docserve-sidebar__pinned-list" {...props} />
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

function SidebarMessage(props: ComponentProps<"div">) {
  return <div className="docserve-sidebar__message" {...props} />
}

function SidebarRetry(props: ComponentProps<"button">) {
  return <button type="button" className="docserve-sidebar__retry" {...props} />
}
