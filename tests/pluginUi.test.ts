import { describe, expect, it } from "vitest";
import { packPlugin, storedZip } from "../scripts/pack-plugin.mjs";
import { cleanFormSpec, formProblem, initialValues } from "../src/lib/plugins/form";
import { joined, prepareRequest, sha256Hex } from "../src/lib/plugins/httpRequest";
import { cleanManifest } from "../src/lib/plugins/manifest";
import { createLogLimiter, LOGS_PER_SECOND, MAX_LOG_TEXT } from "../src/lib/plugins/logLimit";
import { cleanBar, createPluginUi, MAX_LOG_LINES, MAX_PROGRESS, withBar, withoutPlugin, withProgress } from "../src/lib/plugins/uiStore";
import { readFileSync } from "node:fs";

describe("form specs", () => {
  const spec = {
    title: "Send",
    submit: "Send",
    fields: [
      { type: "text", name: "subject", label: "Subject", required: true },
      { type: "select", name: "order", options: [{ value: "any" }, { value: "inOrder", label: "In order" }], value: "nope" },
      { type: "checkbox", name: "remind", value: true },
      { type: "rows", name: "signers", label: "Signers", min: 1, max: 3, addLabel: "Add Signer", fields: [{ type: "text", name: "name", label: "Name", required: true }, { type: "email", name: "email", label: "Email", required: true }] },
    ],
  };

  it("cleans a spec and builds starting values", () => {
    const cleaned = cleanFormSpec(spec);
    expect(cleaned.ok).toBe(true);
    if (!cleaned.ok) {
      return;
    }
    expect(cleaned.spec.fields[1]).toMatchObject({ label: "order", value: "any", options: [{ value: "any", label: "any" }, { value: "inOrder", label: "In order" }] });
    expect(initialValues(cleaned.spec)).toEqual({ subject: "", order: "any", remind: true, signers: [{ name: "", email: "" }] });
  });

  it("refuses what it can't draw", () => {
    for (const bad of [null, {}, { fields: [] }, { fields: [{ type: "html", name: "a" }] }, { fields: [{ type: "text", name: "a b" }] }, { fields: [{ type: "text", name: "a" }, { type: "text", name: "a" }] }, { fields: [{ type: "select", name: "a", options: [] }] }, { fields: [{ type: "rows", name: "r", fields: [{ type: "rows", name: "x", fields: [] }] }] }, { fields: Array.from({ length: 41 }, (_, index) => ({ type: "text", name: `f${index}` })) }]) {
      expect(cleanFormSpec(bad).ok).toBe(false);
    }
  });

  it("checks required fields, emails, and row counts", () => {
    const cleaned = cleanFormSpec(spec);
    if (!cleaned.ok) {
      throw new Error(cleaned.reason);
    }
    const values = initialValues(cleaned.spec);
    expect(formProblem(cleaned.spec, values)).toContain("Subject");
    expect(formProblem(cleaned.spec, { ...values, subject: "Hi" })).toContain("Name");
    expect(formProblem(cleaned.spec, { ...values, subject: "Hi", signers: [{ name: "A", email: "nope" }] })).toContain("email");
    expect(formProblem(cleaned.spec, { ...values, subject: "Hi", signers: [] })).toContain("at least 1");
    expect(formProblem(cleaned.spec, { ...values, subject: "Hi", signers: [{ name: "A", email: "a@example.com" }] })).toBeNull();
  });
});

describe("prepareRequest", () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const held = (id: string) => (id === "h1" ? bytes : id === "h2" ? new Uint8Array([9]) : null);
  const handle = { id: "h1", size: 3, sha256: "x" };

  it("describes plain, JSON, and handle bodies", () => {
    expect(prepareRequest({ url: "https://a.example.com" }, held)).toEqual({ described: { url: "https://a.example.com", headers: {} }, body: null });
    expect(new TextDecoder().decode(prepareRequest({ url: "u", body: "hi" }, held).body!)).toBe("hi");
    const json = prepareRequest({ url: "u", method: "POST", headers: { "X-A": "1", bad: 3 }, body: { json: { a: 1 } } }, held);
    expect(json.described).toEqual({ url: "u", method: "POST", headers: { "X-A": "1", "content-type": "application/json" } });
    expect(new TextDecoder().decode(json.body!)).toBe('{"a":1}');
    expect(prepareRequest({ url: "u", headers: { "Content-Type": "application/vnd.x+json" }, body: { json: 1 } }, held).described.headers).toEqual({ "Content-Type": "application/vnd.x+json" });
    expect(prepareRequest({ url: "u", body: handle }, held).body).toBe(bytes);
  });

  it("describes multipart bodies with file bytes in order", () => {
    const { described, body } = prepareRequest({ url: "u", body: { multipart: [{ name: "title", value: "T" }, { name: "a", file: handle, filename: "a.pdf" }, { name: "b", file: { id: "h2" } }] } }, held);
    expect(described.multipart).toEqual([{ name: "title", value: "T" }, { name: "a", filename: "a.pdf", size: 3 }, { name: "b", filename: "file", size: 1 }]);
    expect([...body!]).toEqual([1, 2, 3, 9]);
    expect([...joined([new Uint8Array([1]), new Uint8Array(), new Uint8Array([2, 3])])]).toEqual([1, 2, 3]);
  });

  it("marks a request as signed in only for a plugin that may sign in", () => {
    expect(() => prepareRequest({ url: "u", auth: true }, held)).toThrow("“auth” permission");
    expect(prepareRequest({ url: "u", auth: true }, held, true).described).toEqual({ url: "u", headers: {}, auth: true });
    expect(prepareRequest({ url: "u" }, held, true).described).toEqual({ url: "u", headers: {} });
    expect(() => prepareRequest({ url: "u", auth: true, headers: { Authorization: "Bearer mine" } }, held, true)).toThrow("authorization");
    expect(prepareRequest({ url: "u", headers: { Authorization: "Bearer mine" } }, held, true).described.headers).toEqual({ Authorization: "Bearer mine" });
  });

  it("refuses missing urls, dropped handles, and unknown bodies", () => {
    expect(() => prepareRequest({}, held)).toThrow("url");
    expect(() => prepareRequest({ url: "u", body: { id: "gone" } }, held)).toThrow("no longer held");
    expect(() => prepareRequest({ url: "u", body: { multipart: [{ name: "a" }] } }, held)).toThrow("value or a file");
    expect(() => prepareRequest({ url: "u", body: 4 }, held)).toThrow("body");
  });

  it("hashes bytes", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("plugin UI store", () => {
  it("keeps bars per tab and plugin", () => {
    const bar = { text: "Waiting", actions: [] };
    const one = withBar({}, "tab-1", "p", bar);
    const two = withBar(withBar(one, "tab-1", "q", bar), "tab-2", "p", bar);
    expect(two).toEqual({ "tab-1": { p: bar, q: bar }, "tab-2": { p: bar } });
    expect(withoutPlugin(two, "p")).toEqual({ "tab-1": { q: bar } });
    expect(withBar(one, "tab-1", "p", null)).toEqual({});
  });

  it("cleans bars", () => {
    expect(cleanBar(null, "P", ["a", "c", "d", "e"])).toBeNull();
    expect(cleanBar({ text: " " }, "P", ["a", "c", "d", "e"])).toBeNull();
    expect(cleanBar({ text: "\u202e\u200b" }, "P", ["a", "c", "d", "e"])).toBeNull();
    expect(cleanBar({ text: "Si\u202egned", actions: [{ title: "\u200b", command: "a" }] }, "P", ["a", "c", "d", "e"])).toEqual({ plugin: "P", text: "Signed", actions: [] });
    expect(cleanBar({ text: "Hi", actions: [{ title: "A", command: "a" }, { title: "", command: "b" }, "x", { title: "C", command: "c" }, { title: "D", command: "d" }, { title: "E", command: "e" }] }, "P", ["a", "c", "d", "e"])).toEqual({
      plugin: "P",
      text: "Hi",
      actions: [{ title: "A", command: "a" }, { title: "C", command: "c" }, { title: "D", command: "d" }],
    });
  });

  it("offers only the plugin's listed commands on a bar", () => {
    expect(cleanBar({ text: "Hi", actions: [{ title: "A", command: "a" }, { title: "B", command: "hidden" }] }, "P", ["a"])?.actions).toEqual([{ title: "A", command: "a" }]);
  });

  it("keeps a few progress notes per plugin", () => {
    let progress = [{ id: "x", pluginId: "q", label: "other" }];
    for (let index = 0; index < MAX_PROGRESS + 3; index += 1) {
      progress = withProgress(progress, { id: String(index), pluginId: "p", label: "" });
    }
    expect(progress.filter((item) => item.pluginId === "p").map((item) => item.id)).toEqual(["3", "4", "5", "6", "7"]);
    expect(progress.some((item) => item.pluginId === "q")).toBe(true);
  });

  it("drops log lines that come too fast and cuts long ones", () => {
    let time = 0;
    const sent: string[] = [];
    const log = createLogLimiter((_level, text) => sent.push(text), () => time);
    for (let index = 0; index < LOGS_PER_SECOND + 10; index += 1) {
      log("log", "x".repeat(MAX_LOG_TEXT + 5));
    }
    expect(sent).toHaveLength(LOGS_PER_SECOND);
    expect(sent[0]).toHaveLength(MAX_LOG_TEXT);
    time = 1000;
    log("log", "later");
    expect(sent.slice(-2)).toEqual(["10 log lines were dropped because the plugin logged too fast.", "later"]);
  });

  it("caps logs, queues forms, and forgets a plugin", async () => {
    const ui = createPluginUi();
    for (let index = 0; index < MAX_LOG_LINES + 5; index += 1) {
      ui.log("p", "log", `line ${index}`);
    }
    expect(ui.getState().logs.p).toHaveLength(MAX_LOG_LINES);
    expect(ui.getState().logs.p.at(-1)?.text).toBe(`line ${MAX_LOG_LINES + 4}`);
    const spec = { title: "", text: "", submit: "OK", fields: [] };
    const first = ui.askForm("p", "P", spec);
    const second = ui.askForm("q", "Q", spec);
    ui.startProgress({ id: "1", pluginId: "p", label: "Working" });
    ui.setBar("tab-1", "p", { plugin: "P", text: "Hi", actions: [] });
    ui.forget("p");
    expect(await first).toBeNull();
    expect(ui.getState()).toMatchObject({ bars: {}, progress: [] });
    expect(ui.getState().forms).toHaveLength(1);
    ui.getState().forms[0].answer({ a: "b" });
    expect(await second).toEqual({ a: "b" });
  });
});

describe("the sample plugin", () => {
  it("has a manifest Clumsy accepts and packs into a small zip", () => {
    const manifest = cleanManifest(JSON.parse(readFileSync("examples/plugins/hello/manifest.json", "utf8")));
    expect(manifest.ok && manifest.manifest.commands.map((command) => command.id)).toEqual(["describe", "note", "clear-note", "count"]);
    const zip = packPlugin("examples/plugins/hello");
    expect(zip.subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
    expect(zip.includes(Buffer.from("manifest.json"))).toBe(true);
    expect(storedZip([]).length).toBe(22);
  });
});
