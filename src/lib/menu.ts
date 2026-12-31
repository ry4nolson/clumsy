import { LogicalPosition } from "@tauri-apps/api/dpi";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { acceleratorFor, commandById, contentAvailable, documentAvailable, needsContent, platformSupports, themeCommandId, type Command, type CommandId, type MenuName, type PlatformAbilities } from "./commands";
import { arrangeCommands } from "./markupArrange";
import { type PluginCommandId, type PluginMenuGroup, type PluginMenuItem, type TabKind, whenMatches } from "./plugins/registry";
import type { RecentEntry } from "./recent";
import { themeChoices, type ThemeChoice } from "./themes";
import type { ScrollModeName, SpreadModeName, ViewModes } from "./viewModes";

type Predefined = "Services" | "Hide" | "HideOthers" | "ShowAll" | "Cut" | "Copy" | "Paste" | "SelectAll" | "Fullscreen" | "Minimize" | "Maximize" | "BringAllToFront";
type Slot = CommandId | "-" | "recent" | "sources" | { predefined: Predefined } | { submenu: string; slots: CommandId[] };

const themeSlots = themeChoices.map((choice) => themeCommandId(choice.id));
const arrangeSlots = Object.keys(arrangeCommands) as CommandId[];

export const layoutCommands = (slots: Slot[]): CommandId[] =>
  slots.flatMap((slot) => (typeof slot === "object" ? ("submenu" in slot ? slot.slots : []) : slot === "-" || slot === "recent" || slot === "sources" ? [] : [slot]));

const RECENT_LIMIT = 10;

export const menuLayout: Array<[MenuName, Slot[]]> = [
  [
    "Clumsy",
    [
      "about",
      "checkUpdates",
      "makeDefault",
      "makeDefaultMarkdown",
      "-",
      { predefined: "Services" },
      "-",
      { predefined: "Hide" },
      { predefined: "HideOthers" },
      { predefined: "ShowAll" },
      "-",
      "quit",
    ],
  ],
  [
    "File",
    [
      "newTab",
      "newWindow",
      "open",
      "recent",
      "sources",
      "newPdfFromImages",
      "combineFiles",
      "compareWithFile",
      "overlayDrawings",
      "-",
      "exportPagesAsImages",
      "exportAsPdf",
      "exportComparison",
      "-",
      "closeTab",
      "closeWindow",
      "reopenClosedTab",
      "-",
      "save",
      "saveAs",
      "saveAll",
      "-",
      "revealInFinder",
      "documentProperties",
      "-",
      "compressPdf",
      "recognizeText",
      "setPassword",
      "removePassword",
      "-",
      "print",
      "printPoster",
    ],
  ],
  [
    "Edit",
    [
      "undo",
      "redo",
      "-",
      { predefined: "Cut" },
      { predefined: "Copy" },
      { predefined: "Paste" },
      { predefined: "SelectAll" },
      "-",
      "find",
      "findNext",
      "findPrevious",
      "useSelectionForFind",
    ],
  ],
  [
    "View",
    [
      "commandPalette",
      "-",
      "toggleSidebar",
      "showPages",
      "showOutline",
      "showMarkups",
      "showToolChest",
      "showAttachments",
      "showLayers",
      "toggleDocumentMap",
      "toggleMarkdownSource",
      "-",
      "splitRight",
      "closeSplit",
      "-",
      "compareSplitPanes",
      "swapComparison",
      "toggleLinkedScroll",
      "endComparison",
      "-",
      "actualSize",
      "zoomIn",
      "zoomOut",
      "fitWidth",
      "fitPage",
      "-",
      "rotateLeft",
      "rotateRight",
      "-",
      "scrollVertical",
      "scrollHorizontal",
      "scrollWrapped",
      "scrollPage",
      "-",
      "spreadNone",
      "spreadOdd",
      "spreadEven",
      "-",
      "toggleCaretBrowsing",
      { submenu: "Theme", slots: themeSlots },
      "toggleDarkPages",
      "toggleInvertImages",
      "toggleFieldHighlights",
      "toggleFormScripts",
      "-",
      "startSlideshow",
      "startSlideshowHere",
      "presentInWindow",
      "-",
      { predefined: "Fullscreen" },
    ],
  ],
  [
    "Go",
    ["previousPage", "nextPage", "firstPage", "lastPage", "-", "goBack", "goForward", "-", "quickOpen", "goToPage", "-", "nextField", "previousField", "-", "nextChange", "previousChange"],
  ],
  ["Pages", ["insertPages", "-", "rotatePagesLeft", "rotatePagesRight", "cropPages", "-", "deletePages", "extractPages", "exportSelectedPagesAsImages", "printSelectedPages", "-", "pageLabels", "setScale"]],
  [
    "Tools",
    [
      "toolSelect",
      "toolHand",
      "toolSelectMarkups",
      "toolHighlight",
      "toolUnderline",
      "toolStrikeout",
      "toolText",
      "toolDraw",
      "toolComment",
      "-",
      "highlightSelection",
      "underlineSelection",
      "strikeoutSelection",
      "commentSelection",
      "-",
      "redact",
      "redactSelection",
      "-",
      "shapeRectangle",
      "shapeEllipse",
      "shapeCloud",
      "shapeLine",
      "shapeArrow",
      "toolStamp",
      { submenu: "Align and Distribute", slots: arrangeSlots },
      "-",
      "measureLength",
      "measurePath",
      "measureArea",
      "measureAngle",
      "measureVolume",
      "measureFill",
      "-",
      "saveAsTool",
      "addToToolChest",
      "exportToolChest",
      "importToolChest",
      "-",
      "copyMarkups",
      "copyMarkupSummary",
      "exportMarkups",
      "exportMarkupSummary",
      "-",
      "addImage",
      "sign",
      "newSignature",
      "-",
      "signDigitally",
      "certifyDocument",
      "addValidationData",
      "sealWithTimestamp",
      "-",
      "markCheck",
      "markCross",
      "markDot",
      "markDate",
      "-",
      "resetForm",
      "flattenForm",
    ],
  ],
  ["Plugins", ["managePlugins", "installPlugin", "-", "loadPluginFolder", "reloadPlugins"]],
  [
    "Window",
    [
      { predefined: "Minimize" },
      { predefined: "Maximize" },
      "-",
      "nextTab",
      "previousTab",
      "-",
      "focusLeftPane",
      "focusRightPane",
      "moveTabLeft",
      "moveTabRight",
      "moveTabToNewWindow",
      "-",
      { predefined: "BringAllToFront" },
    ],
  ],
  ["Help", ["keyboardShortcuts", "whatsNew", "-", "openGitHub", "reportIssue"]],
];

const popupPredefined = new Set<Predefined>(["Cut", "Copy", "Paste", "SelectAll"]);

export function visibleSlots(slots: Slot[], platform: PlatformAbilities, popup = false) {
  const shown = slots.filter((slot) =>
    typeof slot === "object" ? "submenu" in slot || !popup || popupPredefined.has(slot.predefined) : slot === "-" || slot === "recent" || slot === "sources" || platformSupports(commandById.get(slot)!, platform),
  );
  const result: Slot[] = [];
  for (const slot of shown) {
    if (slot !== "-" || (result.length && result[result.length - 1] !== "-")) {
      result.push(slot);
    }
  }
  return result.at(-1) === "-" ? result.slice(0, -1) : result;
}

const scrollModeCommands: Record<ScrollModeName, CommandId> = {
  vertical: "scrollVertical",
  horizontal: "scrollHorizontal",
  wrapped: "scrollWrapped",
  page: "scrollPage",
};

const spreadModeCommands: Record<SpreadModeName, CommandId> = { none: "spreadNone", odd: "spreadOdd", even: "spreadEven" };

const radioCommands = new Set<CommandId>([...Object.values(scrollModeCommands), ...Object.values(spreadModeCommands), ...themeSlots]);

const checkCommands = new Set<CommandId>([
  "toggleDocumentMap",
  "toggleMarkdownSource",
  "toggleDarkPages",
  "toggleInvertImages",
  "toggleCaretBrowsing",
  "toggleFieldHighlights",
  "toggleFormScripts",
  ...Object.values(scrollModeCommands),
  ...Object.values(spreadModeCommands),
  ...themeSlots,
]);

export type MenuState = {
  hasDocument: boolean;
  hasMarkdown: boolean;
  markdownSource: boolean;
  split: boolean;
  comparing: boolean;
  comparingPdf?: boolean;
  documentMap: boolean;
  documentMapAvailable: boolean;
  darkPages: boolean;
  invertImages: boolean;
  caretBrowsing: boolean;
  hasForm: boolean;
  isProtected: boolean;
  hasAttachments: boolean;
  hasLayers: boolean;
  fieldHighlights: boolean;
  formScripts: boolean;
  theme: ThemeChoice;
} & ViewModes;

export function checkedCommands(state: MenuState): Set<CommandId> {
  const checks: Array<[CommandId, boolean]> = [
    ["toggleDocumentMap", state.documentMap && state.documentMapAvailable],
    ["toggleMarkdownSource", state.hasMarkdown && state.markdownSource],
    ["toggleDarkPages", state.darkPages],
    ["toggleInvertImages", state.invertImages],
    ["toggleCaretBrowsing", state.caretBrowsing],
    ["toggleFieldHighlights", state.fieldHighlights],
    ["toggleFormScripts", state.formScripts],
    [scrollModeCommands[state.scrollMode], state.hasDocument],
    [spreadModeCommands[state.spreadMode], state.hasDocument],
    [themeCommandId(state.theme), true],
  ];
  return new Set(checks.flatMap(([id, checked]) => (checked ? [id] : [])));
}

export type AppMenu = {
  activate: () => Promise<void>;
  popup: (x: number, y: number) => Promise<void>;
  setState: (state: MenuState) => Promise<void>;
  setRecent: (entries: RecentEntry[]) => Promise<void>;
  setPlugins: (groups: PluginMenuGroup[], kind: TabKind, sources: PluginMenuItem[]) => Promise<void>;
};

type MenuCallbacks = {
  onCommand: (id: CommandId) => void;
  onOpenRecent: (entry: RecentEntry) => void;
  onClearRecent: () => void;
  onPluginCommand: (id: PluginCommandId) => void;
  platform: PlatformAbilities;
  popup: boolean;
  ownsAppMenu: () => Promise<boolean>;
};

export async function installAppMenu(callbacks: MenuCallbacks): Promise<AppMenu> {
  const documentItems: Array<[Command, MenuItem | CheckMenuItem]> = [];
  const checkItems = new Map<CommandId, CheckMenuItem>();
  const splitItems: MenuItem[] = [];
  const comparisonItems: [Command, MenuItem][] = [];
  const contentItems: Array<[Command, MenuItem | CheckMenuItem]> = [];
  const recentMenu = await Submenu.new({ text: "Open Recent", items: [] });
  const sourcesMenu = await Submenu.new({ text: "Open From", items: [await MenuItem.new({ text: "No Plugin Sources", enabled: false })] });

  const commandItem = async (id: CommandId) => {
    const command = commandById.get(id)!;
    const accelerator = command.combos.map(acceleratorFor).find(Boolean) ?? undefined;
    const options = {
      text: command.label,
      accelerator,
      action: () => {
        callbacks.onCommand(id);
        if (radioCommands.has(id)) {
          checkItems.get(id)?.setChecked(true);
        }
      },
    };
    const item = checkCommands.has(id) ? await CheckMenuItem.new({ ...options, checked: false }) : await MenuItem.new(options);
    if (item instanceof CheckMenuItem) {
      checkItems.set(id, item);
    }
    if (needsContent(command)) {
      contentItems.push([command, item]);
    } else if (command.needsDocument || command.needsMarkdown) {
      documentItems.push([command, item]);
    }
    if (command.needsSplit && item instanceof MenuItem) {
      splitItems.push(item);
    }
    if (command.needsComparison && item instanceof MenuItem) {
      comparisonItems.push([command, item]);
    }
    return item;
  };

  const submenuItem = async (text: string, ids: CommandId[]) => {
    const items = [];
    for (const id of ids) {
      items.push(await commandItem(id));
    }
    return Submenu.new({ text, items });
  };

  const slotItem = (slot: Slot) => {
    if (slot === "-") {
      return PredefinedMenuItem.new({ item: "Separator" });
    }
    if (slot === "recent" || slot === "sources") {
      return Promise.resolve(slot === "recent" ? recentMenu : sourcesMenu);
    }
    if (typeof slot === "object") {
      return "submenu" in slot ? submenuItem(slot.submenu, slot.slots) : PredefinedMenuItem.new({ item: slot.predefined });
    }
    return commandItem(slot);
  };

  const itemsFor = async (slots: Slot[]) => {
    const items = [];
    for (const slot of visibleSlots(slots, callbacks.platform, callbacks.popup)) {
      items.push(await slotItem(slot));
    }
    return items;
  };
  const [[, appSlots], ...documentMenus] = menuLayout;
  const submenus = [];
  let pluginsMenu: Submenu | null = null;
  let pluginItems = 0;
  for (const [name, slots] of callbacks.popup ? documentMenus : menuLayout) {
    const submenu = await Submenu.new({ text: name, items: await itemsFor(slots) });
    pluginsMenu = name === "Plugins" ? submenu : pluginsMenu;
    submenus.push(submenu);
  }
  const appItems = callbacks.popup ? [await slotItem("-"), ...(await itemsFor(appSlots))] : [];
  const menu = await Menu.new({ items: [...submenus, ...appItems] });
  if (!callbacks.popup && (await callbacks.ownsAppMenu())) {
    await menu.setAsAppMenu();
  }

  return {
    async activate() {
      if (!callbacks.popup) {
        await menu.setAsAppMenu();
      }
    },
    async popup(x, y) {
      await menu.popup(new LogicalPosition(x, y));
    },
    async setState(state) {
      const checked = checkedCommands(state);
      await Promise.all([
        ...documentItems.map(([command, item]) => item.setEnabled(documentAvailable(command, state))),
        ...splitItems.map((item) => item.setEnabled(state.split)),
        ...comparisonItems.map(([command, item]) => item.setEnabled(state.comparing && (!command.needsPdfComparison || !!state.comparingPdf))),
        ...contentItems.map(([command, item]) => item.setEnabled(documentAvailable(command, state) && contentAvailable(command, state))),
        checkItems.get("toggleDocumentMap")?.setEnabled(state.documentMapAvailable),
        ...[...checkItems].map(([id, item]) => item.setChecked(checked.has(id))),
      ]);
    },
    async setPlugins(groups, kind, sources) {
      for (const item of await sourcesMenu.items()) {
        await sourcesMenu.remove(item);
      }
      const from = sources.map(({ id, label }) => MenuItem.new({ text: `${label}…`, action: () => callbacks.onPluginCommand(id) }));
      await sourcesMenu.append(await Promise.all(from.length ? from : [MenuItem.new({ text: "No Plugin Sources", enabled: false })]));
      if (!pluginsMenu) {
        return;
      }
      const existing = await pluginsMenu.items();
      for (const item of existing.slice(existing.length - pluginItems)) {
        await pluginsMenu.remove(item);
      }
      const items = [];
      for (const group of groups) {
        items.push(await PredefinedMenuItem.new({ item: "Separator" }));
        items.push(await MenuItem.new({ text: group.name, enabled: false }));
        for (const { id, label, when } of group.items) {
          items.push(await MenuItem.new({ text: label, enabled: whenMatches(when, kind), action: () => callbacks.onPluginCommand(id) }));
        }
      }
      pluginItems = items.length;
      if (items.length) {
        await pluginsMenu.append(items);
      }
    },
    async setRecent(entries) {
      for (const item of await recentMenu.items()) {
        await recentMenu.remove(item);
      }
      if (!entries.length) {
        await recentMenu.append(await MenuItem.new({ text: "No Recent Files", enabled: false }));
        return;
      }
      const items = [];
      for (const entry of entries.slice(0, RECENT_LIMIT)) {
        items.push(await MenuItem.new({ text: `${entry.name}  —  ${entry.location}`, action: () => callbacks.onOpenRecent(entry) }));
      }
      items.push(await PredefinedMenuItem.new({ item: "Separator" }));
      items.push(await MenuItem.new({ text: "Clear Recently Opened", action: callbacks.onClearRecent }));
      await recentMenu.append(items);
    },
  };
}
