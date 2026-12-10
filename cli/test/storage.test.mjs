import { test } from "node:test"
import assert from "node:assert/strict"
import { persisted } from "../src/widget/lib/storage.js"

test("persisted values use JSON and fall back when parsing fails", () => {
  const values = new Map([["existing", "false"], ["enabled", "true"], ["legacy", "list"]])
  const previous = globalThis.localStorage
  globalThis.localStorage = {
    get length() { return values.size },
    clear: () => values.clear(),
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: (key) => { values.delete(key) },
  }
  try {
    assert.equal(persisted("missing", true).value, true)
    assert.equal(persisted("existing", true).value, false)
    assert.equal(persisted("enabled", false).value, true)
    const flag = persisted("existing", false)
    flag.value = true
    assert.equal(values.get("existing"), "true")
    assert.equal(flag.value, true)
    assert.equal(persisted("legacy", "default").value, "default")
    const text = persisted("text", "")
    text.value = "list"
    assert.equal(values.get("text"), '"list"')
    assert.equal(text.value, "list")
    const number = persisted("number", 0)
    number.value = 42
    assert.equal(number.value, 42)
    const array = persisted("array", [])
    array.value = ["a", "b"]
    assert.deepEqual(array.value, ["a", "b"])
    assert.equal(persisted("existing", false, { parse: () => false }).value, false)
  } finally {
    if (previous === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previous
  }
})
