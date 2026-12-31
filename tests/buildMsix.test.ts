import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM build script without type declarations
import { fillManifest, msixVersion, storeIdentity } from "../scripts/build-msix.mjs";

const template = readFileSync("src-tauri/windows/AppxManifest.xml", "utf8");

describe("msixVersion", () => {
  it("never starts with 0 and leaves the last number to the Store", () => {
    expect(msixVersion("0.35.0")).toBe("1.35.0.0");
    expect(msixVersion("1.0.2")).toBe("2.0.2.0");
  });

  it("refuses anything but X.Y.Z", () => {
    expect(() => msixVersion("1.0")).toThrow();
  });
});

describe("fillManifest", () => {
  it("fills every placeholder and escapes what goes in", () => {
    const identity = storeIdentity({ MSIX_IDENTITY_NAME: "123.Clumsy", MSIX_PUBLISHER: 'CN=A "B" & C', MSIX_PUBLISHER_NAME: "A & B" });
    const manifest = fillManifest(template, { ...identity, VERSION: "1.35.0.0" });
    expect(manifest).toContain('Name="123.Clumsy" Publisher="CN=A &quot;B&quot; &amp; C" Version="1.35.0.0"');
    expect(manifest).toContain("<PublisherDisplayName>A &amp; B</PublisherDisplayName>");
    expect(manifest).not.toContain("{{");
  });

  it("refuses a placeholder with no value", () => {
    expect(() => fillManifest("{{MISSING}}", {})).toThrow("MISSING");
  });

  it("only names logos the icons folder has", () => {
    const logos = [...template.matchAll(/Assets\\([\w.]+)/g)].map((match) => match[1]);
    expect(logos.length).toBeGreaterThan(0);
    logos.forEach((logo) => expect(existsSync(`src-tauri/icons/${logo}`)).toBe(true));
  });
});
