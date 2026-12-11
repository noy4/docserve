import type { CSSProperties } from "react"
import { ICON_CHEVRON, ICON_FILE } from "../icons.js"
import type { TreeModel } from "../tree-model.js"
import type { TreeNode } from "../tree.js"
import { Favicon, SidebarPage } from "./PageList.js"
import { PinButton } from "./PinButton.js"
import type { PinModel } from "../pin-model.js"

export interface TreeListProps {
  model: TreeModel
  isActive: (page: DocPage) => boolean
  pin: PinModel
}

export function TreeList({ model, isActive, pin }: TreeListProps) {
  const nodes = model.nodes.value
  const collapsed = new Set(model.collapsed.value)

  if (!nodes.length)
    return <p className="docserve-sidebar__message">No pages</p>

  return (
    <div className="docserve-sidebar__tree" role="tree" aria-label="Pages">
      {nodes.map((node) => (
        <TreeRow
          key={node.path}
          node={node}
          depth={0}
          collapsed={collapsed}
          model={model}
          isActive={isActive}
          pin={pin}
        />
      ))}
    </div>
  )
}

interface TreeRowProps {
  node: TreeNode<DocPage>
  depth: number
  collapsed: Set<string>
  model: TreeModel
  isActive: (page: DocPage) => boolean
  pin: PinModel
}

function TreeRow({ node, depth, collapsed, model, isActive, pin }: TreeRowProps) {
  // One 16px slot per row: a chevron for folders, an icon for pages. Both
  // start at the same offset, so every label lines up column for column.
  const style = { paddingLeft: `${8 + depth * 14}px` }

  if (node.isFolder) {
    const open = !collapsed.has(node.path)

    return (
      <div className="docserve-sidebar__tree-branch" role="none">
        <button
          type="button"
          className="docserve-sidebar__tree-row docserve-sidebar__tree-row--folder"
          role="treeitem"
          aria-expanded={open}
          aria-level={depth + 1}
          style={style}
          onClick={() => model.toggleFolder(node.path)}
        >
          <span
            className="docserve-sidebar__tree-slot docserve-sidebar__tree-caret"
            data-open={open ? "" : undefined}
            dangerouslySetInnerHTML={{ __html: ICON_CHEVRON }}
          />
          <span className="docserve-sidebar__tree-label">{node.name}</span>
        </button>
        {open && (
          <div
            className="docserve-sidebar__tree-group"
            role="group"
            style={{ "--docserve-tree-guide": `${16 + depth * 14}px` } as CSSProperties}
          >
            {node.children.map((child) => (
              <TreeRow
                key={child.path}
                node={child}
                depth={depth + 1}
                collapsed={collapsed}
                model={model}
                isActive={isActive}
                pin={pin}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  const page = node.data
  if (!page) return null

  const active = isActive(page)

  return (
    <SidebarPage>
      <a
        className="docserve-sidebar__tree-row docserve-sidebar__tree-row--page"
        role="treeitem"
        aria-level={depth + 1}
        aria-current={active ? "page" : undefined}
        href={page.url}
        title={page.title}
        style={style}
      >
        {page.favicon ? (
          <span className="docserve-sidebar__tree-slot docserve-sidebar__tree-icon">
            <Favicon src={page.favicon} />
          </span>
        ) : (
          <span
            className="docserve-sidebar__tree-slot docserve-sidebar__tree-icon"
            dangerouslySetInnerHTML={{ __html: ICON_FILE }}
          />
        )}
        <span className="docserve-sidebar__tree-label">{node.name}</span>
      </a>
      <PinButton model={pin} page={page} />
    </SidebarPage>
  )
}
