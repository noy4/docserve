import assert from "node:assert/strict"
import { test } from "node:test"
import { createPlugins } from "../src/widget/plugins.js"

test("plugins run only on declared page kinds and clean up once", () => {
  const calls = []
  const registry = createPlugins(() => /** @type {DocserveContext} */ (/** @type {unknown} */ ({ pageKind: "gallery" })))
  /** @type {DocservePlugin} */
  const documentPlugin = { id: "document", pages: ["document"], setup: () => { calls.push("document") } }
  /** @type {DocservePlugin} */
  const bothPlugin = {
    id: "both",
    setup: () => {
      calls.push("setup")
      return () => { calls.push("cleanup") }
    },
  }
  registry.use(documentPlugin)
  registry.use(bothPlugin)
  registry.use(bothPlugin)
  registry.dispose()
  assert.deepEqual(calls, ["setup", "cleanup"])
  registry.use({ id: "empty", pages: [], setup: () => { calls.push("empty") } })
  assert.deepEqual(calls, ["setup", "cleanup"])
})

test("an unspecified pages list also runs on documents", () => {
  let called = false
  const registry = createPlugins(() => /** @type {DocserveContext} */ (/** @type {unknown} */ ({ pageKind: "document" })))
  registry.use({ id: "both", setup: () => { called = true } })
  assert.equal(called, true)
  registry.dispose()
})
