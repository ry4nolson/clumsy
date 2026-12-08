import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { crc32 } from "node:zlib";

const FILES = ["manifest.json", "main.js", "icon.svg", "README.md"];
const REQUIRED = ["manifest.json", "main.js"];
const MAX_PACKAGE = 2 * 1024 * 1024;

const u16 = (value) => {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
};
const u32 = (value) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value >>> 0);
  return buffer;
};

export function storedZip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const shared = [u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc32(data)), u32(data.length), u32(data.length), u16(nameBytes.length), u16(0)];
    const local = Buffer.concat([u32(0x04034b50), ...shared, nameBytes, data]);
    central.push(Buffer.concat([u32(0x02014b50), u16(20), ...shared, u16(0), u16(0), u16(0), u32(0), u32(offset), nameBytes]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(directory.length), u32(offset), u16(0)]);
  return Buffer.concat([...locals, directory, end]);
}

export function packPlugin(folder) {
  const missing = REQUIRED.filter((name) => !existsSync(join(folder, name)));
  if (missing.length) {
    throw new Error(`${folder} has no ${missing.join(" or ")}.`);
  }
  JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
  const entries = FILES.filter((name) => existsSync(join(folder, name))).map((name) => ({ name, data: readFileSync(join(folder, name)) }));
  const zip = storedZip(entries);
  if (zip.length > MAX_PACKAGE) {
    throw new Error("A plugin package can be at most 2 MB.");
  }
  return zip;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const folder = resolve(process.argv[2] ?? ".");
  const output = resolve(process.argv[3] ?? `${basename(folder)}.clumsyplugin`);
  try {
    writeFileSync(output, packPlugin(folder));
    console.log(output);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
