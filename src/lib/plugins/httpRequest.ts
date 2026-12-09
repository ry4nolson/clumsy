export type BytesHandle = { id: string; size: number; sha256: string; type?: string };

export const DOWNLOAD_PREFIX = "download-";

export type DescribedPart = { name: string; value: string } | { name: string; filename: string; size: number };

export type DescribedRequest = { url: string; method?: string; headers: Record<string, string>; multipart?: DescribedPart[]; auth?: true; download?: true; blob?: string };

export type PreparedRequest = { described: DescribedRequest; body: Uint8Array | null };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const isHandle = (value: unknown): value is { id: string } => isRecord(value) && typeof value.id === "string";

const hasHeader = (headers: Record<string, string>, name: string) => Object.keys(headers).some((key) => key.toLowerCase() === name);

export function joined(chunks: Uint8Array[]) {
  const body = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}

export function prepareRequest(options: unknown, bytesOf: (id: string) => Uint8Array | null, maySignIn = false): PreparedRequest {
  if (!isRecord(options) || typeof options.url !== "string") {
    throw new Error("clumsy.http.request needs a url.");
  }
  if (options.auth && !maySignIn) {
    throw new Error("A request with auth needs the “auth” permission in the plugin's manifest.");
  }
  const headers = Object.fromEntries(Object.entries(isRecord(options.headers) ? options.headers : {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  if (options.auth && hasHeader(headers, "authorization")) {
    throw new Error("A request with auth can't set its own authorization header.");
  }
  const described: DescribedRequest = { url: options.url, headers };
  if (options.auth) {
    described.auth = true;
  }
  if (typeof options.method === "string") {
    described.method = options.method;
  }
  if (options.download) {
    described.download = true;
  }
  const held = (handle: { id: string }) => {
    const bytes = bytesOf(handle.id);
    if (!bytes) {
      throw new Error("That document content is no longer held. Ask for it again in the command that sends it.");
    }
    return bytes;
  };
  const { body } = options;
  if (body === undefined || body === null) {
    return { described, body: null };
  }
  if (typeof body === "string") {
    return { described, body: new TextEncoder().encode(body) };
  }
  if (isHandle(body) && body.id.startsWith(DOWNLOAD_PREFIX)) {
    described.blob = body.id;
    return { described, body: null };
  }
  if (isHandle(body)) {
    return { described, body: held(body) };
  }
  if (isRecord(body) && "json" in body) {
    if (!hasHeader(headers, "content-type")) {
      headers["content-type"] = "application/json";
    }
    return { described, body: new TextEncoder().encode(JSON.stringify(body.json ?? null)) };
  }
  if (isRecord(body) && Array.isArray(body.multipart)) {
    const files: Uint8Array[] = [];
    described.multipart = body.multipart.map((part: unknown) => {
      if (!isRecord(part) || typeof part.name !== "string") {
        throw new Error("Each multipart part needs a name.");
      }
      if (typeof part.value === "string") {
        return { name: part.name, value: part.value };
      }
      if (!isHandle(part.file)) {
        throw new Error(`The “${part.name}” part needs a value or a file.`);
      }
      const bytes = held(part.file);
      files.push(bytes);
      return { name: part.name, filename: typeof part.filename === "string" && part.filename ? part.filename : "file", size: bytes.length };
    });
    return { described, body: files.length === 1 ? files[0] : joined(files) };
  }
  throw new Error("clumsy.http.request doesn't understand that body.");
}

export async function sha256Hex(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
