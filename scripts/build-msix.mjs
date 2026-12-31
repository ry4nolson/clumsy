#!/usr/bin/env node
// Packs a built clumsy.exe into the unsigned MSIX that gets uploaded to the Microsoft Store.
// Run on Windows after `pnpm tauri build`. Usage: node scripts/build-msix.mjs <output.msix>
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SDK_BIN = "C:\\Program Files (x86)\\Windows Kits\\10\\bin";

const LOGOS = ["StoreLogo.png", "Square44x44Logo.png", "Square71x71Logo.png", "Square150x150Logo.png", "Square310x310Logo.png"];

// The Store refuses a major version of 0 and keeps the fourth number for itself.
export function msixVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) {
    throw new Error(`Version must be X.Y.Z, got ${version}`);
  }
  return `${Number(match[1]) + 1}.${match[2]}.${match[3]}.0`;
}

export function storeIdentity(env) {
  return {
    IDENTITY_NAME: env.MSIX_IDENTITY_NAME || "Clumsy.Development",
    PUBLISHER: env.MSIX_PUBLISHER || "CN=Clumsy Development",
    PUBLISHER_NAME: env.MSIX_PUBLISHER_NAME || "Clumsy Development",
  };
}

function escapeXml(text) {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

export function fillManifest(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) {
      throw new Error(`No value for ${key} in the package manifest`);
    }
    return escapeXml(values[key]);
  });
}

function findMakeAppx() {
  const versions = readdirSync(SDK_BIN)
    .filter((name) => /^10\./.test(name))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const found = versions.map((version) => join(SDK_BIN, version, "x64", "makeappx.exe")).find(existsSync);
  if (!found) {
    throw new Error("makeappx.exe isn't installed; add the Windows SDK");
  }
  return found;
}

function main(output) {
  if (!output) {
    throw new Error("Usage: node scripts/build-msix.mjs <output.msix>");
  }
  const { version } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const stage = mkdtempSync(join(tmpdir(), "clumsy-msix-"));
  mkdirSync(join(stage, "Assets"));
  copyFileSync("src-tauri/target/release/clumsy.exe", join(stage, "clumsy.exe"));
  LOGOS.forEach((logo) => copyFileSync(join("src-tauri/icons", logo), join(stage, "Assets", logo)));
  const template = readFileSync("src-tauri/windows/AppxManifest.xml", "utf8");
  writeFileSync(join(stage, "AppxManifest.xml"), fillManifest(template, { ...storeIdentity(process.env), VERSION: msixVersion(version) }));
  mkdirSync(dirname(resolve(output)), { recursive: true });
  execFileSync(findMakeAppx(), ["pack", "/o", "/d", stage, "/p", resolve(output)], { stdio: "inherit" });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]);
}
