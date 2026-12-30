import { describe, expect, it } from "vitest";
import {
  acceleratorFor,
  commandAvailable,
  commandById,
  commands,
  comboFromEvent,
  displayCombo,
  movesCaret,
  resolveCommand,
  shortcutFor,
  type CommandId,
  type KeyInput,
} from "../src/lib/commands";

const codeFor = (key: string) => {
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^\d$/.test(key)) return `Digit${key}`;
  return { "=": "Equal", "-": "Minus", "\\": "Backslash", "[": "BracketLeft", "]": "BracketRight", "/": "Slash" }[key] ?? key;
};

function eventFor(combo: string): KeyInput {
  const parts = combo.split("+");
  const key = parts.pop()!;
  return {
    key,
    code: codeFor(key),
    metaKey: parts.includes("mod"),
    ctrlKey: parts.includes("ctrl"),
    shiftKey: parts.includes("shift"),
    altKey: parts.includes("alt"),
  };
}

describe("command table", () => {
  it("resolves every listed combo to its own command", () => {
    for (const command of commands) {
      for (const combo of command.combos) {
        expect(resolveCommand(eventFor(combo), true, false), `${command.id} ${combo}`).toBe(command.id);
      }
    }
  });

  it("never assigns one combo to two commands", () => {
    const seen = new Map<string, string>();
    for (const command of commands) {
      for (const combo of command.combos) {
        const key = comboFromEvent(eventFor(combo), true)!;
        expect(seen.get(key), `${combo} used by ${seen.get(key)} and ${command.id}`).toBeUndefined();
        seen.set(key, command.id);
      }
    }
  });

  it("gives every menu command with a modifier combo a valid accelerator", () => {
    for (const command of commands.filter((candidate) => candidate.menu)) {
      const accelerator = command.combos.map(acceleratorFor).find(Boolean);
      if (accelerator) {
        expect(accelerator).toMatch(/^(((Ctrl|Shift|Alt|CmdOrCtrl)\+)+([A-Z0-9]|Equal|Minus|Backslash|BracketLeft|BracketRight|Slash|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Tab|F\d{1,2})|F\d{1,2})$/);
      }
    }
  });
});

describe("commandAvailable", () => {
  const available = (id: CommandId, context: Parameters<typeof commandAvailable>[1]) => commandAvailable(commandById.get(id)!, context);
  const markdownTab = { hasDocument: false, hasMarkdown: true, split: false, comparing: false };
  const pdfTab = { hasDocument: true, hasMarkdown: false, split: false, comparing: false };

  it("offers Export Comparison Report only during a PDF comparison", () => {
    expect(available("exportComparison", { ...pdfTab, comparing: true, comparingPdf: true })).toBe(true);
    expect(available("exportComparison", { ...markdownTab, comparing: true })).toBe(false);
    expect(available("nextChange", { ...markdownTab, comparing: true })).toBe(true);
  });

  it("offers printing only where the platform can print, and Print Selected Pages for PDFs only", () => {
    for (const id of ["print", "printSelectedPages"] as const) {
      expect(commandById.get(id)?.needsDocument, id).toBe(true);
      expect(available(id, { ...pdfTab, canPrint: true }), id).toBe(true);
      expect(available(id, { ...pdfTab, hasDocument: false, hasMarkdown: false, canPrint: true }), id).toBe(false);
      expect(available(id, pdfTab), id).toBe(false);
    }
    expect(available("print", { ...markdownTab, canPrint: true })).toBe(true);
    expect(available("print", markdownTab)).toBe(false);
    expect(available("printSelectedPages", { ...markdownTab, canPrint: true })).toBe(false);
    expect(commandById.get("print")?.menu).toBe("File");
    expect(commandById.get("printSelectedPages")?.menu).toBe("Pages");
  });

  it("offers Print Poster for PDFs, on computers that can print", () => {
    expect(commandById.get("printPoster")).toMatchObject({ menu: "File", label: "Print Poster…", combos: [] });
    expect(available("printPoster", { ...pdfTab, canPrint: true, desktopShell: true })).toBe(true);
    expect(available("printPoster", { ...pdfTab, canPrint: true, desktopShell: false })).toBe(false);
    expect(available("printPoster", { ...pdfTab, desktopShell: true })).toBe(false);
    expect(available("printPoster", { ...markdownTab, canPrint: true, desktopShell: true })).toBe(false);
  });

  it("offers Export as PDF for Markdown only, and not on phones", () => {
    const command = commandById.get("exportAsPdf")!;
    expect(command).toMatchObject({ menu: "File", label: "Export as PDF…", combos: [] });
    expect(available("exportAsPdf", { ...markdownTab, desktopShell: true })).toBe(true);
    expect(available("exportAsPdf", { ...pdfTab, desktopShell: true })).toBe(false);
    expect(available("exportAsPdf", { ...markdownTab, hasMarkdown: false, desktopShell: true })).toBe(false);
    expect(available("exportAsPdf", { ...markdownTab, desktopShell: false })).toBe(false);
  });

  it("offers the digital signature commands for PDFs, only where the platform can sign", () => {
    for (const id of ["signDigitally", "certifyDocument", "addValidationData", "sealWithTimestamp"] as const) {
      expect(commandById.get(id)?.menu, id).toBe("Tools");
      expect(available(id, { ...pdfTab, canSignDigitally: true }), id).toBe(true);
      expect(available(id, pdfTab), id).toBe(false);
      expect(available(id, { ...markdownTab, canSignDigitally: true }), id).toBe(false);
    }
  });

  it("offers Set Password for any PDF and Remove Password only for protected ones", () => {
    expect(available("setPassword", pdfTab)).toBe(true);
    expect(available("setPassword", markdownTab)).toBe(false);
    expect(available("removePassword", pdfTab)).toBe(false);
    expect(available("removePassword", { ...pdfTab, isProtected: true })).toBe(true);
    expect(available("removePassword", { ...markdownTab, isProtected: true })).toBe(false);
    expect(commandById.get("setPassword")?.menu).toBe("File");
  });

  it("offers file commands for Markdown tabs and keeps PDF-only ones off", () => {
    for (const id of ["save", "saveAs", "find", "findNext", "toggleSidebar", "showOutline", "zoomIn", "firstPage", "toggleMarkdownSource", "compareWithFile"] as const) {
      expect(available(id, markdownTab), id).toBe(true);
    }
    for (const id of ["fitWidth", "rotateRight", "toolHighlight", "deletePages", "exportPagesAsImages", "goToPage", "showPages"] as const) {
      expect(available(id, markdownTab), id).toBe(false);
    }
  });

  it("only offers the source toggle for Markdown tabs", () => {
    expect(available("toggleMarkdownSource", pdfTab)).toBe(false);
    expect(available("fitWidth", pdfTab)).toBe(true);
    expect(available("open", { ...pdfTab, hasDocument: false })).toBe(true);
  });

  it("offers form commands only for PDFs with fields", () => {
    for (const id of ["nextField", "previousField", "resetForm", "flattenForm"] as const) {
      expect(available(id, pdfTab), id).toBe(false);
      expect(available(id, { ...pdfTab, hasForm: true }), id).toBe(true);
      expect(available(id, { ...markdownTab, hasForm: true }), id).toBe(false);
    }
    expect(available("markCheck", pdfTab)).toBe(true);
    expect(available("markDate", markdownTab)).toBe(false);
  });

  it("binds the source toggle to VS Code's preview shortcut", () => {
    expect(resolveCommand({ key: "V", code: "KeyV", metaKey: true, ctrlKey: false, shiftKey: true, altKey: false }, true, false)).toBe("toggleMarkdownSource");
  });
});

describe("resolveCommand", () => {
  it("uses physical keys so Option combos work", () => {
    expect(resolveCommand({ key: "ª", code: "Digit9", metaKey: true, altKey: true, ctrlKey: false, shiftKey: false }, true, false)).toBe("fitPage");
    expect(resolveCommand({ key: "ß", code: "KeyS", metaKey: true, altKey: true, ctrlKey: false, shiftKey: false }, true, false)).toBe("saveAll");
  });

  it("treats shift+= as zoom in", () => {
    expect(resolveCommand({ key: "+", code: "Equal", metaKey: true, shiftKey: true, altKey: false, ctrlKey: false }, true, false)).toBe("zoomIn");
  });

  it("ignores plain keys while typing but keeps command keys and Escape", () => {
    expect(resolveCommand(eventFor("h"), true, true)).toBeNull();
    expect(resolveCommand(eventFor("Home"), true, true)).toBeNull();
    expect(resolveCommand(eventFor("mod+f"), true, true)).toBe("find");
    expect(resolveCommand(eventFor("Escape"), true, true)).toBe("escape");
  });

  it("leaves caret movement to text fields while typing", () => {
    expect(resolveCommand(eventFor("mod+ArrowUp"), true, false)).toBe("firstPage");
    expect(resolveCommand(eventFor("mod+ArrowDown"), true, false)).toBe("lastPage");
    expect(resolveCommand(eventFor("mod+ArrowUp"), true, true)).toBeNull();
    expect(resolveCommand(eventFor("mod+ArrowDown"), true, true)).toBeNull();
    expect(resolveCommand(eventFor("alt+mod+ArrowUp"), true, true)).toBe("previousPage");
    expect(resolveCommand(eventFor("ctrl+mod+ArrowLeft"), true, true)).toBe("moveTabLeft");
    expect(resolveCommand(eventFor("mod+ArrowDown"), true, true, false)).toBe("lastPage");
    expect(resolveCommand(eventFor("h"), true, true, false)).toBeNull();
  });

  it("follows the code editor layout", () => {
    expect(resolveCommand(eventFor("mod+b"), true, false)).toBe("toggleSidebar");
    expect(resolveCommand(eventFor("mod+shift+e"), true, false)).toBe("showPages");
    expect(resolveCommand(eventFor("mod+shift+o"), true, false)).toBe("showOutline");
    expect(resolveCommand(eventFor("mod+n"), true, false)).toBe("newTab");
    expect(resolveCommand(eventFor("mod+t"), true, false)).toBe("newTab");
    expect(resolveCommand(eventFor("mod+shift+n"), true, false)).toBe("newWindow");
    expect(resolveCommand(eventFor("mod+shift+t"), true, false)).toBe("reopenClosedTab");
    expect(resolveCommand(eventFor("ctrl+g"), true, false)).toBe("goToPage");
    expect(resolveCommand(eventFor("mod+p"), true, false)).toBe("print");
    expect(resolveCommand(eventFor("alt+mod+p"), true, false)).toBe("quickOpen");
    expect(resolveCommand(eventFor("mod+shift+p"), true, false)).toBe("commandPalette");
    expect(resolveCommand(eventFor("mod+1"), true, false)).toBe("tab1");
    expect(resolveCommand(eventFor("ctrl+-"), true, false)).toBe("goBack");
    expect(resolveCommand(eventFor("ctrl+shift+-"), true, false)).toBe("goForward");
    expect(resolveCommand(eventFor("F7"), true, false)).toBe("toggleCaretBrowsing");
  });

  it("ignores unlisted combos", () => {
    expect(resolveCommand(eventFor("mod+j"), true, false)).toBeNull();
    expect(resolveCommand(eventFor("shift+h"), true, false)).toBeNull();
  });

  it("opens keyboard shortcuts with either combo", () => {
    expect(resolveCommand(eventFor("mod+k"), true, false)).toBe("keyboardShortcuts");
    expect(resolveCommand(eventFor("mod+/"), true, false)).toBe("keyboardShortcuts");
  });

  it("maps Ctrl to the command modifier off macOS", () => {
    expect(resolveCommand({ key: "o", code: "KeyO", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }, false, false)).toBe("open");
  });
});

describe("movesCaret", () => {
  it("covers the text navigation keys", () => {
    for (const combo of ["ArrowUp", "mod+ArrowUp", "shift+mod+ArrowDown", "alt+ArrowLeft", "shift+alt+ArrowRight", "mod+Home", "End"]) {
      expect(movesCaret(combo), combo).toBe(true);
    }
    for (const combo of ["alt+mod+ArrowUp", "ctrl+mod+ArrowLeft", "ctrl+ArrowUp", "mod+b", "PageDown"]) {
      expect(movesCaret(combo), combo).toBe(false);
    }
  });
});

describe("shortcutFor", () => {
  it("shows a command's first combo", () => {
    expect(shortcutFor("toggleSidebar", true)).toBe("⌘B");
    expect(shortcutFor("newTab", true)).toBe("⌘N");
    expect(shortcutFor("newTab", false)).toBe("Ctrl+N");
    expect(shortcutFor("combineFiles", true)).toBeNull();
  });
});

describe("acceleratorFor and displayCombo", () => {
  it("builds Tauri accelerators", () => {
    expect(acceleratorFor("mod+shift+s")).toBe("Shift+CmdOrCtrl+S");
    expect(acceleratorFor("ctrl+mod+h")).toBe("Ctrl+CmdOrCtrl+H");
    expect(acceleratorFor("alt+mod+ArrowDown")).toBe("Alt+CmdOrCtrl+ArrowDown");
    expect(acceleratorFor("mod+\\")).toBe("CmdOrCtrl+Backslash");
    expect(acceleratorFor("h")).toBeNull();
    expect(acceleratorFor("F7")).toBe("F7");
    expect(acceleratorFor("ctrl+shift+-")).toBe("Ctrl+Shift+Minus");
  });

  it("formats macOS symbols in Apple's order", () => {
    expect(displayCombo("mod+shift+alt+ArrowUp", true)).toBe("⌥⇧⌘↑");
    expect(displayCombo("ctrl+mod+h", true)).toBe("⌃⌘H");
    expect(displayCombo("Escape", true)).toBe("Esc");
    expect(displayCombo("mod+shift+s", false)).toBe("Shift+Ctrl+S");
  });
});
