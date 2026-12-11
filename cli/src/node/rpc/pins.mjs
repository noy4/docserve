import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { homeDir } from "../instances/state.mjs"
import { RpcError } from "./index.mjs"

export function registerPins(rpc, { docsDir }) {
  // Example: ~/.docserve/folders/reports-a1b2c3d4e5f67890/settings.json
  const name = Array.from(basename(docsDir).replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "")).slice(0, 40).join("") || "folder"
  const hash = createHash("sha256").update(docsDir).digest("hex").slice(0, 16)
  const dir = join(homeDir(), "folders", `${name}-${hash}`)
  const file = join(dir, "settings.json")

  function read() {
    try {
      const settings = JSON.parse(readFileSync(file, "utf8"))
      if (!settings || typeof settings !== "object" || Array.isArray(settings))
        throw new Error("Invalid settings file")
      const pins = settings.pins ?? []
      if (!Array.isArray(pins) || pins.some((pin) => typeof pin !== "string"))
        throw new Error("Invalid pins in settings file")
      return { ...settings, pins }
    } catch (error) {
      if (error?.code === "ENOENT") return { pins: [] }
      throw error
    }
  }

  rpc.register("docserve:pins:list", () => read().pins)
  rpc.register("docserve:pins:set", (url, pinned) => {
    if (typeof url !== "string" || !url.startsWith("/") || typeof pinned !== "boolean")
      throw new RpcError("Invalid pin", 400)
    const settings = read()
    const pins = settings.pins.filter((item) => item !== url)
    if (pinned) pins.push(url)
    mkdirSync(dir, { recursive: true })
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, JSON.stringify({ ...settings, pins }), { mode: 0o600 })
    renameSync(temporary, file)
    return pins
  })
}
