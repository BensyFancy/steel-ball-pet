// npm run playground: serves the project on http://localhost, then starts Firefox with the
// extension loaded (web-ext run) and opens playground/index.html, a test page whose control
// panel drives the pet. (Firefox doesn't run content scripts on file: pages, so the page
// has to come from a local server.)
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".glb": "model/gltf-binary", ".mp3": "audio/mpeg",
};

// only the playground and the images it shows are served, and only to localhost (the Host
// check stops other websites from reaching this server through DNS rebinding)
const SERVED = ["playground", "assets"].map((d) => path.join(root, d) + path.sep);
let hosts = [];

const server = createServer(async (req, res) => {
  if (req.method !== "GET" || !hosts.includes(req.headers.host)) { res.writeHead(403).end(); return; }
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400).end(); return; }
  const file = path.join(root, rel.endsWith("/") ? rel + "index.html" : rel);
  if (!SERVED.some((dir) => file.startsWith(dir))) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});

server.listen(Number(process.env.PORT) || 0, "127.0.0.1", () => {
  const { port } = server.address();
  hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  const page = `http://localhost:${port}/playground/`;
  console.log(`Playground at ${page}`);
  const child = spawn("npx", ["--yes", "web-ext", "run", "--source-dir", root, "--start-url", page, ...process.argv.slice(2)],
    { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  child.on("exit", (code) => { server.close(); process.exit(code ?? 0); });
});
