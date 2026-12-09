import { createServer } from "node:http";
import { readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

const PORT = Number(process.env.SHELF_PORT ?? 8787);
const PAGE = 50;
const MAX_UPLOAD = 512 * 1024 * 1024;
const root = resolve(process.argv[2] ?? ".");
const isDocument = (name) => /\.(pdf|md|markdown)$/i.test(name);

function located(ref) {
  const path = resolve(root, ref ?? "");
  if (path !== root && !path.startsWith(root + sep)) {
    throw Object.assign(new Error("outside the shelf"), { status: 400 });
  }
  return path;
}

const versionOf = async (path) => {
  const { mtimeMs, size } = await stat(path);
  return `${Math.round(mtimeMs)}-${size}`;
};

async function walk(folder) {
  const found = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) {
      continue;
    }
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await walk(path)));
    } else if (isDocument(entry.name)) {
      found.push(path);
    }
  }
  return found;
}

async function list(url) {
  const folder = located(url.searchParams.get("folder"));
  const query = (url.searchParams.get("query") ?? "").toLowerCase();
  const start = Number(url.searchParams.get("cursor") ?? 0) || 0;
  const refOf = (path) => relative(root, path).split(sep).join("/");
  let items;
  if (query) {
    const matches = (await walk(folder)).filter((path) => refOf(path).toLowerCase().includes(query));
    items = matches.map((path) => ({ ref: refOf(path), name: path.split(sep).pop(), detail: refOf(path) }));
  } else {
    const entries = (await readdir(folder, { withFileTypes: true })).filter((entry) => !entry.name.startsWith(".") && (entry.isDirectory() || isDocument(entry.name)));
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    items = await Promise.all(
      entries.map(async (entry) => {
        const path = join(folder, entry.name);
        const { size } = await stat(path);
        return entry.isDirectory() ? { ref: refOf(path), name: entry.name, folder: true } : { ref: refOf(path), name: entry.name, detail: `${Math.max(1, Math.round(size / 1024))} KB` };
      }),
    );
  }
  const page = items.slice(start, start + PAGE);
  return { items: page, next: start + PAGE < items.length ? String(start + PAGE) : undefined, searchable: true };
}

async function body(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_UPLOAD) {
      throw Object.assign(new Error("too large"), { status: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function answer(request, response) {
  const url = new URL(request.url, `http://localhost:${PORT}`);
  if (request.headers.host !== `localhost:${PORT}`) {
    throw Object.assign(new Error("wrong host"), { status: 403 });
  }
  if (request.method === "GET" && url.pathname === "/list") {
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(await list(url)));
    return;
  }
  if (url.pathname !== "/file" || !isDocument(url.searchParams.get("ref") ?? "")) {
    throw Object.assign(new Error("not found"), { status: 404 });
  }
  const path = located(url.searchParams.get("ref"));
  if (request.method === "GET") {
    const bytes = await readFile(path);
    response.writeHead(200, { "content-type": /\.pdf$/i.test(path) ? "application/pdf" : "text/markdown", "x-version": await versionOf(path) }).end(bytes);
    return;
  }
  if (request.method === "PUT") {
    if (request.headers["x-version"] !== (await versionOf(path))) {
      throw Object.assign(new Error("changed since it was opened"), { status: 409 });
    }
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, await body(request));
    await rename(temporary, path);
    response.writeHead(200, { "x-version": await versionOf(path) }).end();
    return;
  }
  throw Object.assign(new Error("not allowed"), { status: 405 });
}

createServer((request, response) => {
  answer(request, response).catch((error) => {
    const status = error.status ?? (error.code === "ENOENT" ? 404 : 500);
    response.writeHead(status, { "content-type": "text/plain" }).end(error.message);
  });
}).listen(PORT, "127.0.0.1", () => console.log(`Shelf: serving ${root} at http://localhost:${PORT}`));
