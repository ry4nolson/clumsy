import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM build script without type declarations
import { releaseMessage, sections, slackText } from "../scripts/slack-release.mjs";

describe("slackText", () => {
  it("turns changelog Markdown into Slack mrkdwn", () => {
    expect(slackText("### Added\n\n- **Themes** recolor <things> & [more](https://x.dev/a)\n  - nested")).toBe(
      "*Added*\n\n• *Themes* recolor &lt;things&gt; &amp; <https://x.dev/a|more>\n  • nested",
    );
  });
});

describe("sections", () => {
  it("splits on lines under the limit", () => {
    expect(sections("aaaa\nbbbb\ncccc", 9)).toEqual(["aaaa\nbbbb", "cccc"]);
  });

  it("breaks a line longer than the limit", () => {
    expect(sections("abcdefghij", 5).every((chunk: string) => chunk.length <= 5)).toBe(true);
  });
});

describe("releaseMessage", () => {
  it("posts the notes with links to the release and the comparison", () => {
    const message = releaseMessage({
      version: "0.27.0",
      notes: "### Added\n\n- **Angle**\n\n**Full changelog:** https://github.com/ry4nolson/clumsy/compare/v0.26.0...v0.27.0\n",
      repoUrl: "https://github.com/ry4nolson/clumsy",
    });
    expect(message.text).toBe("Clumsy v0.27.0 is out");
    expect(message.blocks[1]).toEqual({ type: "section", text: { type: "mrkdwn", text: "*Added*\n\n• *Angle*" } });
    const footer = message.blocks.at(-1).elements[0].text;
    expect(footer).toContain("<https://github.com/ry4nolson/clumsy/releases/tag/v0.27.0|Release notes and downloads>");
    expect(footer).toContain("<https://github.com/ry4nolson/clumsy/compare/v0.26.0...v0.27.0|Full changelog>");
  });
});
