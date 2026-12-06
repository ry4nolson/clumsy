#!/usr/bin/env node
// Posts a release's notes to Slack through an incoming webhook (SLACK_WEBHOOK_URL).
// Usage: node scripts/slack-release.mjs <version> <notes-file> <repo-url>
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const SITE_URL = "https://getclumsy.app";
const SECTION_LIMIT = 3000;
const MAX_SECTIONS = 45;

export function slackText(markdown) {
  return markdown
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "<$2|$1>")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/^#{1,6}\s+(.+)$/gm, "*$1*")
    .replace(/^(\s*)[-*]\s+/gm, "$1• ");
}

export function sections(text, limit = SECTION_LIMIT) {
  const chunks = [];
  let current = "";
  for (const line of text.split("\n")) {
    const pieces = line.length > limit ? line.match(new RegExp(`.{1,${limit - 1}}`, "g")) : [line];
    for (const piece of pieces) {
      const next = current ? `${current}\n${piece}` : piece;
      if (next.length > limit) {
        chunks.push(current);
        current = piece;
      } else {
        current = next;
      }
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks.filter((chunk) => chunk.trim());
}

export function releaseMessage({ version, notes, repoUrl }) {
  const releaseUrl = `${repoUrl}/releases/tag/v${version}`;
  const compare = notes.match(/\*\*Full changelog:\*\*\s*(\S+)/i)?.[1];
  const body = notes.replace(/\n*\*\*Full changelog:\*\*[^\n]*/gi, "").trim();
  const chunks = sections(slackText(body || "No changes listed."));
  const shown = chunks.slice(0, MAX_SECTIONS);
  if (chunks.length > shown.length) shown.push(`…and more in the <${releaseUrl}|full release notes>.`);
  const links = [`<${releaseUrl}|Release notes and downloads>`, `<${SITE_URL}|getclumsy.app>`];
  if (compare) links.push(`<${compare}|Full changelog>`);
  return {
    text: `Clumsy v${version} is out`,
    unfurl_links: false,
    unfurl_media: false,
    blocks: [
      { type: "header", text: { type: "plain_text", text: `Clumsy v${version} is out`, emoji: false } },
      ...shown.map((text) => ({ type: "section", text: { type: "mrkdwn", text } })),
      { type: "context", elements: [{ type: "mrkdwn", text: links.join("  ·  ") }] },
    ],
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [version, notesFile, repoUrl] = process.argv.slice(2);
  if (!version || !notesFile || !repoUrl) {
    console.error("Usage: node scripts/slack-release.mjs <version> <notes-file> <repo-url>");
    process.exit(1);
  }
  const webhook = process.env.SLACK_WEBHOOK_URL;
  if (!webhook) {
    console.log("No Slack webhook configured, skipping");
    process.exit(0);
  }
  const message = releaseMessage({
    version,
    notes: readFileSync(notesFile, "utf8"),
    repoUrl: repoUrl.replace(/\/$/, ""),
  });
  const response = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message),
  });
  if (!response.ok) {
    console.error(`Slack answered ${response.status}: ${await response.text()}`);
    process.exit(1);
  }
  console.log(`Posted Clumsy v${version} to Slack`);
}
