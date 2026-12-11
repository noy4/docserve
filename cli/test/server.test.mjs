// End-to-end tests for the docserve server: spawn cli/bin.mjs against temp
// folders and exercise injection, the /__reload broadcast, HTTP status codes,
// and the CLI lifecycle.
//
// Isolation: a random --port per run and DOCSERVE_HOME pointing at a temp
// docserve home keep runs parallel-safe.
import { describe, it, before, after } from "node:test"
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { existsSync, readFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { runServer } from "../src/node/http/server.mjs"
import { listHtmlFiles, shouldIgnore } from "../src/node/docs/scan.mjs"

const CLI = join(dirname(dirname(fileURLToPath(import.meta.url))), "bin.mjs")
const PORT = 20000 + Math.floor(Math.random() * 20000)
const WS_PATH = "/__reload"
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function rpc(port, method, args = []) {
  const response = await fetch(`http://localhost:${port}/__docserve/rpc`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, args }),
  })
  const data = await response.json()
  if (!response.ok || data?.error)
    throw new Error(data?.error?.message ?? `rpc: ${response.status}`)
  return data.result
}

// Resolve once the server reports its bound port via a state file in the dir.
async function waitForState(stateDir, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try {
      for (const entry of readdirSync(stateDir)) {
        if (!entry.endsWith(".json")) continue
        const state = JSON.parse(readFileSync(join(stateDir, entry), "utf8"))
        if (typeof state.port === "number") return state
      }
    } catch { }
    await delay(100)
  }
  throw new Error("server did not write its state file")
}

// Resolve once at least `count` state files exist in the dir.
async function waitForStates(stateDir, count, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try {
      const states = readdirSync(stateDir)
        .filter((entry) => entry.endsWith(".json"))
        .map((entry) => JSON.parse(readFileSync(join(stateDir, entry), "utf8")))
        .filter((state) => typeof state.port === "number")
      if (states.length >= count) return states
    } catch { }
    await delay(100)
  }
  throw new Error(`expected ${count} state files`)
}

// Resolve once the port refuses connections (the server is gone).
async function assertDown(port, timeoutMs = 3000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try {
      await fetch(`http://localhost:${port}/`)
      await delay(100)
    } catch {
      return
    }
  }
  throw new Error(`server on port ${port} is still up`)
}

// Resolve with the next change message matching the predicate; others are skipped.
function waitForChange(ws, match, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout waiting for change")), timeoutMs)
    ws.addEventListener("message", function onMessage(e) {
      let change
      try { change = JSON.parse(e.data) } catch { return }
      if (change?.type === "change" && match(change)) {
        clearTimeout(timer)
        ws.removeEventListener("message", onMessage)
        resolve(change)
      }
    })
    ws.addEventListener("error", (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

// Resolve with the next css message matching the predicate; others are skipped.
function waitForCss(ws, match, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout waiting for css")), timeoutMs)
    ws.addEventListener("message", function onMessage(e) {
      let msg
      try { msg = JSON.parse(e.data) } catch { return }
      if (msg?.type === "css" && match(msg)) {
        clearTimeout(timer)
        ws.removeEventListener("message", onMessage)
        resolve(msg)
      }
    })
    ws.addEventListener("error", (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

describe("docserve server", () => {
  let child
  let port
  let content
  let home
  let otherDir
  let env

  before(async () => {
    content = mkdtempSync(join(tmpdir(), "docserve-content-"))
    home = mkdtempSync(join(tmpdir(), "docserve-home-"))
    otherDir = mkdtempSync(join(tmpdir(), "docserve-other-"))
    env = { ...process.env, DOCSERVE_HOME: home }
    child = spawn(process.execPath, [CLI, content, "--port", String(PORT)], { stdio: "ignore", env })
    const state = await waitForState(join(home, "state"))
    port = state.port
  })

  after(() => {
    child?.kill("SIGTERM")
    for (const dir of [content, home, otherDir]) rmSync(dir, { recursive: true, force: true })
  })

  it("persists pins in folder settings and preserves other settings", async () => {
    assert.deepEqual(await rpc(port, "docserve:pins:list"), [])
    assert.deepEqual(await rpc(port, "docserve:pins:set", ["/page.html", true]), ["/page.html"])
    assert.deepEqual(await rpc(port, "docserve:pins:set", ["/page.html", true]), ["/page.html"])

    const [folder] = readdirSync(join(home, "folders"))
    const file = join(home, "folders", folder, "settings.json")
    const settings = JSON.parse(readFileSync(file, "utf8"))
    writeFileSync(file, JSON.stringify({ ...settings, other: "preserved" }))

    assert.deepEqual(await rpc(port, "docserve:pins:list"), ["/page.html"])
    assert.deepEqual(await rpc(port, "docserve:pins:set", ["/page.html", false]), [])
    assert.equal(JSON.parse(readFileSync(file, "utf8")).other, "preserved")
    await assert.rejects(rpc(port, "docserve:pins:set", ["invalid", true]), /Invalid pin/)
  })

  it("injects the widget tags once with a data-page", async () => {
    writeFileSync(join(content, "page.html"), "<html><body></body></html>")
    const page = await (await fetch(`http://localhost:${port}/page.html`)).text()
    assert.ok(page.includes('src="/__docserve/widget/index.js"'))
    assert.ok(page.includes('href="/__docserve/widget/widget.css"'))
    assert.ok(page.includes('data-page="page.html"'))
    assert.equal(page.split("<!--docserve-widget-->").length, 2, "injected exactly once")
  })

  it("serves the built widget and source stylesheets", async () => {
    const widget = await fetch(`http://localhost:${port}/__docserve/widget/index.js`)
    assert.equal(widget.status, 200)
    assert.match(widget.headers.get("content-type") ?? "", /javascript/)
    const body = await widget.text()
    assert.ok(body.includes("docserve-sidebar"), "widget entry comes from the build")
    assert.ok(!/from\s*["']react["']/.test(body), "React is bundled")
    assert.ok(!body.includes("process.env"), "browser build has no process globals")

    const css = await fetch(`http://localhost:${port}/__docserve/plugins/sidebar/sidebar.css`)
    assert.equal(css.status, 200)
    assert.match(css.headers.get("content-type") ?? "", /text\/css/)
  })

  it("serves the gallery shell with the gallery widget", async () => {
    for (const route of ["/", "/index.html"]) {
      const response = await fetch(`http://localhost:${port}${route}`)
      assert.equal(response.status, 200)
      const gallery = await response.text()
      assert.ok(gallery.includes('id="app"'), "gallery is the SPA shell")
      assert.ok(gallery.includes('data-docs-name="'), "folder identity ships with the shell")
      assert.ok(gallery.includes("/__docserve/gallery/assets/"), "assets resolve under the internal prefix")
      assert.ok(gallery.includes(`<title>${basename(content)}</title>`), "gallery title uses the folder name")
      assert.ok(!gallery.includes("__DOCS_NAME__"), "folder name is substituted")
      assert.ok(!gallery.includes("__DOCS_HUE__"), "folder hue is substituted")
      assert.ok(gallery.includes('data-page-kind="gallery"'), "widget knows this is the gallery")
      assert.ok(gallery.includes('src="/__docserve/widget/index.js"'), "gallery loads the widget")
      assert.ok(gallery.includes('href="/__docserve/widget/widget.css"'), "gallery loads widget styles")

      const script = /src="([^"]*\/__docserve\/gallery\/assets\/[^"]+)"/.exec(gallery)?.[1]
      assert.ok(script, "shell references a built asset")
      const asset = await fetch(`http://localhost:${port}${script}`)
      assert.equal(asset.status, 200)
      assert.match(asset.headers.get("content-type") ?? "", /javascript/)
    }
  })

  it("lists html files with resolved metadata on docserve:pages:list", async () => {
    writeFileSync(join(content, "favicon.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>")
    writeFileSync(join(content, "fav.html"), '<html><head><link rel="icon" href="favicon.svg"><title>Fav</title></head></html>')
    writeFileSync(join(content, "entities.html"), "<html><head><title>Q&amp;A &lt;draft&gt; &#39;26</title></head></html>")
    writeFileSync(join(content, "escaping.html"), '<html><head><link rel="icon" href="../outside.png"></head></html>')

    const files = await rpc(port, "docserve:pages:list")
    assert.ok(Array.isArray(files))
    const page = files.find((f) => f.filePath.endsWith("page.html"))
    assert.ok(page)
    assert.deepEqual(Object.keys(page).sort(), ["created", "filePath", "modified", "title", "url"], "no favicon key when unset")
    assert.equal(page.url, "/page.html")
    assert.equal(page.title, "page.html", "title falls back to the file name")
    assert.equal(typeof page.created, "number")
    assert.equal(typeof page.modified, "number")

    const fav = files.find((f) => f.filePath.endsWith("fav.html"))
    assert.equal(fav.favicon, "/favicon.svg", "relative href resolves against the page URL")
    assert.equal(files.find((f) => f.filePath.endsWith("escaping.html")).favicon, undefined, "hrefs escaping docsDir are dropped")

    const entities = files.find((f) => f.filePath.endsWith("entities.html"))
    assert.equal(entities.title, "Q&A <draft> '26", "title entities are decoded for the gallery")
  })

  it("lists live servers with current first on docserve:servers:list", async () => {
    const otherState = join(home, "state", "45998-other.json")
    writeFileSync(
      otherState,
      JSON.stringify({
        pid: process.pid,
        port: 45998,
        url: "http://localhost:45998/",
        docsDir: otherDir,
      }),
    )

    try {
      const servers = await rpc(port, "docserve:servers:list", [true])
      assert.ok(Array.isArray(servers))
      assert.equal(servers.length, 2)
      assert.equal(servers[0].current, true, "the current server is first")
      assert.equal(servers[0].name, basename(content))
      assert.equal(servers[1].name, basename(otherDir))
      assert.equal(servers[1].current, false)
      assert.deepEqual(Object.keys(servers[0]).sort(), ["current", "hue", "name", "path", "port", "url"])
      assert.equal(servers[0].pid, undefined)
      assert.equal(servers[0].docsDir, undefined)
      assert.equal(servers[0].port, port)
      assert.equal(typeof servers[0].hue, "number")
    } finally {
      rmSync(otherState, { force: true })
    }
  })

  it("returns 404 for unknown RPC methods", async () => {
    const response = await fetch(`http://localhost:${port}/__docserve/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method: "docserve:missing" }),
    })
    assert.equal(response.status, 404)
    assert.match((await response.json()).error.message, /Unknown RPC method/)
  })

  it("returns 404 for unknown internal paths", async () => {
    assert.equal((await fetch(`http://localhost:${port}/__docserve/nope`)).status, 404)
    assert.equal((await fetch(`http://localhost:${port}/__docserve/rpc`)).status, 404)
    assert.equal((await fetch(`http://localhost:${port}/__docserve/nope`, { method: "POST" })).status, 404)
  })

  it("answers 403, 400 and 404 for bad paths", async () => {
    assert.equal((await fetch(`http://localhost:${port}/..%2F..%2Fetc%2Fpasswd`)).status, 403)
    assert.equal((await fetch(`http://localhost:${port}/%zz`)).status, 400)
    assert.equal((await fetch(`http://localhost:${port}/missing.html`)).status, 404)
  })

  it("serves a directory's index.html for slash URLs", async () => {
    mkdirSync(join(content, "sub"), { recursive: true })
    writeFileSync(join(content, "sub", "index.html"), "<html><head><title>Sub</title></head><body>sub index</body></html>")

    const slash = await fetch(`http://localhost:${port}/sub/`)
    assert.equal(slash.status, 200)
    const body = await slash.text()
    assert.ok(body.includes("sub index"), "/sub/ serves sub/index.html")
    assert.ok(body.includes('data-page="sub/index.html"'), "directory index gets the widget")

    const explicit = await fetch(`http://localhost:${port}/sub/index.html`)
    assert.ok((await explicit.text()).includes("sub index"), "/sub/index.html serves the same file")

    const bare = await fetch(`http://localhost:${port}/sub`, { redirect: "manual" })
    assert.equal(bare.status, 301, "/sub redirects to the slash form")
    assert.equal(bare.headers.get("location"), `http://localhost:${port}/sub/`)
  })

  it("targets only the page whose file changed", async () => {
    mkdirSync(join(content, "nested"), { recursive: true })
    const changed = join(content, "nested/changed.html")
    writeFileSync(changed, "<html>before</html>")
    writeFileSync(join(content, "nested/untouched.html"), "<html>before</html>")
    await delay(150)

    const ws = new WebSocket(`ws://localhost:${port}${WS_PATH}`)
    await once(ws, "open")
    try {
      writeFileSync(changed, "<html>after</html>")
      const change = await waitForChange(ws, (c) => c.pages.includes("nested/changed.html"))
      assert.deepEqual(change, {
        type: "change",
        pages: ["nested/changed.html"],
        contentSetChanged: false,
        templateChanged: false,
      })
    } finally {
      ws.close()
    }
  })

  it("flags content additions and removals for a gallery reload", async () => {
    const ws = new WebSocket(`ws://localhost:${port}${WS_PATH}`)
    await once(ws, "open")
    const file = join(content, "tmp-gallery-add.html")
    try {
      writeFileSync(file, "<html></html>")
      assert.deepEqual(await waitForChange(ws, (c) => c.contentSetChanged), {
        type: "change",
        pages: ["tmp-gallery-add.html"],
        contentSetChanged: true,
        templateChanged: false,
      })

      rmSync(file)
      assert.deepEqual(await waitForChange(ws, (c) => c.contentSetChanged), {
        type: "change",
        pages: ["tmp-gallery-add.html"],
        contentSetChanged: true,
        templateChanged: false,
      })
    } finally {
      rmSync(file, { force: true })
      ws.close()
    }
  })

  it("broadcasts one css message for a burst of stylesheet edits", async () => {
    const dir = mkdtempSync(join(tmpdir(), "docserve-css-"))
    const testPort = 36000 + Math.floor(Math.random() * 8000)
    const { close } = await runServer({ docsDir: dir, port: testPort })
    const ws = new WebSocket(`ws://localhost:${testPort}${WS_PATH}`)
    await once(ws, "open")
    try {
      writeFileSync(join(dir, "a.css"), "body{}")
      writeFileSync(join(dir, "b.css"), "body{}")
      const msg = await waitForCss(ws, (c) => c.files.includes("a.css") && c.files.includes("b.css"))
      assert.deepEqual([...msg.files].sort(), ["a.css", "b.css"])
    } finally {
      ws.close()
      close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("ignores stylesheet changes under hidden directories", async () => {
    const dir = mkdtempSync(join(tmpdir(), "docserve-css-ignore-"))
    const testPort = 36000 + Math.floor(Math.random() * 8000)
    const { close } = await runServer({ docsDir: dir, port: testPort })
    const ws = new WebSocket(`ws://localhost:${testPort}${WS_PATH}`)
    await once(ws, "open")
    try {
      mkdirSync(join(dir, ".git"), { recursive: true })
      writeFileSync(join(dir, ".git", "hidden.css"), "body{}")
      await assert.rejects(waitForCss(ws, () => true, 700), /timeout/)
    } finally {
      ws.close()
      close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // Runs last: it stops the server under test.
  it("points at the running server for the same folder and stops it", () => {
    const status = spawnSync(process.execPath, [CLI, "status"], { env, encoding: "utf8" })
    assert.equal(status.status, 0)
    assert.match(status.stdout, /localhost:\d+/)

    const same = spawnSync(process.execPath, [CLI, content], { env, encoding: "utf8" })
    assert.equal(same.status, 0)
    assert.match(same.stdout, /already serving this folder/)

    const stop = spawnSync(process.execPath, [CLI, "stop"], { env, encoding: "utf8" })
    assert.equal(stop.status, 0)
    assert.equal(spawnSync(process.execPath, [CLI, "status"], { env, encoding: "utf8" }).status, 1)
  })

  it("rejects an invalid --port", () => {
    const result = spawnSync(process.execPath, [CLI, content, "--port", "0"], { env, encoding: "utf8" })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /--port expects an integer/)
  })

  it("gracefully shuts down by closing active sockets and releasing the port", async () => {
    const testDir = mkdtempSync(join(tmpdir(), "docserve-graceful-"))
    const testPort = 35000 + Math.floor(Math.random() * 10000)
    const { server, wss, close } = await runServer({ docsDir: testDir, port: testPort })
    const ws = new WebSocket(`ws://localhost:${testPort}/__reload`)
    await once(ws, "open")
    assert.equal(wss.clients.size, 1)

    close()
    await assertDown(testPort)
    assert.equal(wss.clients.size, 0)
    rmSync(testDir, { recursive: true, force: true })
  })

  it("ignores hidden files and directories, and node_modules", async () => {
    assert.equal(shouldIgnore(".git/HEAD"), true)
    assert.equal(shouldIgnore("sub/.git/config"), true)
    assert.equal(shouldIgnore("node_modules/pkg/index.html"), true)
    assert.equal(shouldIgnore("sub/node_modules/pkg/index.html"), true)
    assert.equal(shouldIgnore(".DS_Store"), true)
    assert.equal(shouldIgnore(".draft.html"), true)
    assert.equal(shouldIgnore("sub/.draft.html"), true)
    assert.equal(shouldIgnore("valid.html"), false)
    assert.equal(shouldIgnore("sub/valid.html"), false)

    const testDir = mkdtempSync(join(tmpdir(), "docserve-ignore-"))
    try {
      mkdirSync(join(testDir, ".git"), { recursive: true })
      mkdirSync(join(testDir, "node_modules", "pkg"), { recursive: true })
      mkdirSync(join(testDir, "sub"), { recursive: true })

      writeFileSync(join(testDir, "index.html"), "<html></html>")
      writeFileSync(join(testDir, ".git", "hidden.html"), "<html></html>")
      writeFileSync(join(testDir, ".draft.html"), "<html></html>")
      writeFileSync(join(testDir, "node_modules", "pkg", "vendor.html"), "<html></html>")
      writeFileSync(join(testDir, "sub", "ok.html"), "<html></html>")
      writeFileSync(join(testDir, "sub", "index.html"), "<html></html>")

      const files = await listHtmlFiles(testDir)
      assert.equal(files.length, 2)
      assert.ok(files.some((file) => file.endsWith("sub/ok.html") || file.endsWith("sub\\ok.html")))
      assert.ok(files.some((file) => file.endsWith("sub/index.html") || file.endsWith("sub\\index.html")))
    } finally {
      rmSync(testDir, { recursive: true, force: true })
    }
  })
})

describe("docserve multi-instance", () => {
  let home
  let dirA
  let dirB
  let env
  let childA
  let childB
  let portA
  let portB

  before(async () => {
    dirA = mkdtempSync(join(tmpdir(), "docserve-multi-a-"))
    dirB = mkdtempSync(join(tmpdir(), "docserve-multi-b-"))
    home = mkdtempSync(join(tmpdir(), "docserve-multi-home-"))
    writeFileSync(join(dirA, "a.html"), "<html><body>A</body></html>")
    writeFileSync(join(dirB, "b.html"), "<html><body>B</body></html>")
    env = { ...process.env, DOCSERVE_HOME: home }
    // Same requested port for both: the second one must fall back +1.
    childA = spawn(process.execPath, [CLI, dirA, "--port", String(PORT)], { stdio: "ignore", env })
    childB = spawn(process.execPath, [CLI, dirB, "--port", String(PORT)], { stdio: "ignore", env })
    const states = await waitForStates(join(home, "state"), 2)
    portA = states.find((state) => state.docsDir === dirA).port
    portB = states.find((state) => state.docsDir === dirB).port
  })

  after(() => {
    childA?.kill("SIGTERM")
    childB?.kill("SIGTERM")
    for (const dir of [dirA, dirB, home]) rmSync(dir, { recursive: true, force: true })
  })

  it("serves two folders concurrently on distinct ports", async () => {
    assert.notEqual(portA, portB, "port fallback gives the second folder its own port")
    const a = await (await fetch(`http://localhost:${portA}/a.html`)).text()
    const b = await (await fetch(`http://localhost:${portB}/b.html`)).text()
    assert.ok(a.includes("<body>A"), "folder A serves its own page")
    assert.ok(b.includes("<body>B"), "folder B serves its own page")

    const stateFiles = readdirSync(join(home, "state")).filter((file) => file.endsWith(".json"))
    assert.equal(stateFiles.length, 2)
    for (const file of stateFiles) {
      const state = JSON.parse(readFileSync(join(home, "state", file), "utf8"))
      assert.equal(typeof state.startedAt, "number", "startedAt is persisted")
    }
  })

  it("keeps reload broadcasts per folder", async () => {
    const wsA = new WebSocket(`ws://localhost:${portA}${WS_PATH}`)
    const wsB = new WebSocket(`ws://localhost:${portB}${WS_PATH}`)
    // Attach both listeners before awaiting: the second socket can open while
    // the first is still connecting, and the event is not replayed.
    await Promise.all([once(wsA, "open"), once(wsB, "open")])
    try {
      // Folder B must stay quiet: a timeout there is the expected outcome.
      const quietB = waitForChange(wsB, () => true, 700).then(
        () => {
          throw new Error("folder B received folder A's change")
        },
        (err) => {
          if (!/timeout/.test(err.message)) throw err
        },
      )
      writeFileSync(join(dirA, "a.html"), "<html><body>A2</body></html>")
      const change = await waitForChange(wsA, (c) => c.pages.includes("a.html"))
      assert.deepEqual(change.pages, ["a.html"])
      await quietB
    } finally {
      wsA.close()
      wsB.close()
    }
  })

  // Runs last: it stops the remaining server under test.
  it("stops one folder without touching the other, then stops all", async () => {
    const stop = spawnSync(process.execPath, [CLI, "stop", dirA], { env, encoding: "utf8" })
    assert.equal(stop.status, 0)
    await assertDown(portA)
    const b = await (await fetch(`http://localhost:${portB}/b.html`)).text()
    assert.ok(b.includes("<body>B"), "the other folder keeps serving")

    const status = spawnSync(process.execPath, [CLI, "status"], { env, encoding: "utf8" })
    assert.equal(status.status, 0)
    assert.match(status.stdout, new RegExp(`localhost:${portB}`))
    assert.doesNotMatch(status.stdout, new RegExp(`localhost:${portA}`))

    const stopAll = spawnSync(process.execPath, [CLI, "stop"], { env, encoding: "utf8" })
    assert.equal(stopAll.status, 0)
    assert.match(stopAll.stdout, new RegExp(`localhost:${portB}`))
    await assertDown(portB)
    assert.equal(spawnSync(process.execPath, [CLI, "status"], { env, encoding: "utf8" }).status, 1)
  })

  it("lists newest instances first by startedAt", () => {
    const sortHome = mkdtempSync(join(tmpdir(), "docserve-sort-"))
    const oldDir = join(sortHome, "old")
    const newDir = join(sortHome, "new")
    mkdirSync(join(sortHome, "state"), { recursive: true })
    writeFileSync(
      join(sortHome, "state", "46001-old.json"),
      JSON.stringify({ pid: process.pid, port: 46001, url: "http://localhost:46001/", docsDir: oldDir, startedAt: 1000 }),
    )
    writeFileSync(
      join(sortHome, "state", "46000-new.json"),
      JSON.stringify({ pid: process.pid, port: 46000, url: "http://localhost:46000/", docsDir: newDir, startedAt: 2000 }),
    )

    try {
      const sortEnv = { ...process.env, DOCSERVE_HOME: sortHome }
      const status = spawnSync(process.execPath, [CLI, "status"], { env: sortEnv, encoding: "utf8" })
      assert.equal(status.status, 0)
      assert.ok(status.stdout.indexOf(newDir) < status.stdout.indexOf(oldDir), "newest instance is listed first")
    } finally {
      rmSync(sortHome, { recursive: true, force: true })
    }
  })

  it("prunes stale instance files with dead pids", () => {
    const stale = join(home, "state", "99999-stale.json")
    writeFileSync(
      stale,
      JSON.stringify({ pid: 999999999, port: 99999, url: "http://localhost:99999/", docsDir: "/gone" }),
    )
    const status = spawnSync(process.execPath, [CLI, "status"], { env, encoding: "utf8" })
    assert.equal(status.status, 1, "no live instances left")
    assert.ok(!existsSync(stale), "the stale file was pruned in place")
  })
})
