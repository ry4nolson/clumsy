import { themeChoices, type ThemeChoice } from "./themes";

export type ThemeCommandId = `theme-${ThemeChoice}`;

export type CommandId =
  | ThemeCommandId
  | "about"
  | "checkUpdates"
  | "makeDefault"
  | "makeDefaultMarkdown"
  | "newTab"
  | "reopenClosedTab"
  | "newWindow"
  | "moveTabToNewWindow"
  | "open"
  | "combineFiles"
  | "newPdfFromImages"
  | "exportPagesAsImages"
  | "exportAsPdf"
  | "exportSelectedPagesAsImages"
  | "print"
  | "printSelectedPages"
  | "printPoster"
  | "compressPdf"
  | "recognizeText"
  | "documentProperties"
  | "setPassword"
  | "removePassword"
  | "compareWithFile"
  | "overlayDrawings"
  | "compareSplitPanes"
  | "exportComparison"
  | "nextChange"
  | "previousChange"
  | "swapComparison"
  | "toggleLinkedScroll"
  | "endComparison"
  | "closeTab"
  | "closeWindow"
  | "save"
  | "saveAs"
  | "saveAll"
  | "revealInFinder"
  | "undo"
  | "redo"
  | "find"
  | "findNext"
  | "findPrevious"
  | "useSelectionForFind"
  | "toggleSidebar"
  | "toggleMarkdownSource"
  | "showPages"
  | "showOutline"
  | "toggleDocumentMap"
  | "actualSize"
  | "zoomIn"
  | "zoomOut"
  | "fitWidth"
  | "fitPage"
  | "rotateRight"
  | "rotateLeft"
  | "toggleDarkPages"
  | "toggleInvertImages"
  | "scrollVertical"
  | "scrollHorizontal"
  | "scrollWrapped"
  | "scrollPage"
  | "spreadNone"
  | "spreadOdd"
  | "spreadEven"
  | "toggleCaretBrowsing"
  | "startSlideshow"
  | "startSlideshowHere"
  | "presentInWindow"
  | "toggleFieldHighlights"
  | "toggleFormScripts"
  | "previousPage"
  | "nextPage"
  | "firstPage"
  | "lastPage"
  | "goToPage"
  | "goBack"
  | "goForward"
  | "nextField"
  | "previousField"
  | "quickOpen"
  | "commandPalette"
  | "toolSelect"
  | "toolHand"
  | "toolSelectMarkups"
  | "toolHighlight"
  | "toolText"
  | "toolDraw"
  | "toolComment"
  | "toolUnderline"
  | "toolStrikeout"
  | "highlightSelection"
  | "underlineSelection"
  | "strikeoutSelection"
  | "commentSelection"
  | "redact"
  | "redactSelection"
  | "shapeRectangle"
  | "shapeEllipse"
  | "shapeCloud"
  | "shapeLine"
  | "shapeArrow"
  | "measureLength"
  | "measurePath"
  | "measureArea"
  | "measureAngle"
  | "measureVolume"
  | "measureFill"
  | "showMarkups"
  | "showToolChest"
  | "showAttachments"
  | "showLayers"
  | "saveAsTool"
  | "addToToolChest"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "alignTop"
  | "alignMiddle"
  | "alignBottom"
  | "distributeHorizontally"
  | "distributeVertically"
  | "exportToolChest"
  | "importToolChest"
  | "managePlugins"
  | "installPlugin"
  | "loadPluginFolder"
  | "reloadPlugins"
  | "copyMarkups"
  | "copyMarkupSummary"
  | "exportMarkups"
  | "exportMarkupSummary"
  | "toolStamp"
  | "addImage"
  | "sign"
  | "newSignature"
  | "signDigitally"
  | "certifyDocument"
  | "addValidationData"
  | "sealWithTimestamp"
  | "markCheck"
  | "markCross"
  | "markDot"
  | "markDate"
  | "resetForm"
  | "flattenForm"
  | "insertPages"
  | "rotatePagesLeft"
  | "rotatePagesRight"
  | "cropPages"
  | "deletePages"
  | "extractPages"
  | "pageLabels"
  | "setScale"
  | "nextTab"
  | "previousTab"
  | "splitRight"
  | "closeSplit"
  | "moveTabLeft"
  | "moveTabRight"
  | "focusLeftPane"
  | "focusRightPane"
  | `tab${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | "keyboardShortcuts"
  | "whatsNew"
  | "openGitHub"
  | "reportIssue"
  | "quit"
  | "escape";

export type MenuName = "Clumsy" | "File" | "Edit" | "View" | "Go" | "Pages" | "Tools" | "Plugins" | "Window" | "Help";

export type Command = {
  id: CommandId;
  label: string;
  menu: MenuName | null;
  group?: string;
  combos: string[];
  needsDocument?: boolean;
  markdown?: boolean;
  needsMarkdown?: boolean;
  needsSplit?: boolean;
  needsComparison?: boolean;
  needsPdfComparison?: boolean;
  needsForm?: boolean;
  needsProtection?: boolean;
  needsAttachments?: boolean;
  needsLayers?: boolean;
  needsPrinting?: boolean;
  needsDigitalSigning?: boolean;
  needsDesktop?: boolean;
  needsDefaultApp?: boolean;
};

const tabCommands: Command[] = ([1, 2, 3, 4, 5, 6, 7, 8] as const).map((index) => ({
  id: `tab${index}` as const,
  label: `Show Tab ${index}`,
  menu: null,
  combos: [`mod+${index}`],
}));

export const themeCommandId = (choice: ThemeChoice): ThemeCommandId => `theme-${choice}`;

export const themeOfCommand = (id: string): ThemeChoice | null => themeChoices.find((choice) => themeCommandId(choice.id) === id)?.id ?? null;

const themeCommands: Command[] = themeChoices.map(({ id, label }) => ({ id: themeCommandId(id), label, menu: "View", group: "Theme", combos: [] }));

export const revealLabel = typeof navigator !== "undefined" && navigator.userAgent.includes("Mac") ? "Show in Finder" : "Show in Folder";

export const commands: Command[] = [
  { id: "about", label: "About Clumsy", menu: "Clumsy", combos: [] },
  { id: "checkUpdates", label: "Check for Updates…", menu: "Clumsy", combos: [], needsDesktop: true },
  { id: "makeDefault", label: "Make Clumsy the Default PDF App…", menu: "Clumsy", combos: [], needsDesktop: true, needsDefaultApp: true },
  { id: "makeDefaultMarkdown", label: "Make Clumsy the Default Markdown App…", menu: "Clumsy", combos: [], needsDesktop: true, needsDefaultApp: true },
  { id: "quit", label: "Quit Clumsy", menu: "Clumsy", combos: ["mod+q"], needsDesktop: true },

  { id: "newTab", label: "New Tab", menu: "File", combos: ["mod+n", "mod+t"] },
  { id: "newWindow", label: "New Window", menu: "File", combos: ["mod+shift+n"], needsDesktop: true },
  { id: "reopenClosedTab", label: "Reopen Closed Tab", menu: "File", combos: ["mod+shift+t"] },
  { id: "open", label: "Open…", menu: "File", combos: ["mod+o"] },
  { id: "combineFiles", label: "Combine Files…", menu: "File", combos: [] },
  { id: "newPdfFromImages", label: "New PDF from Images…", menu: "File", combos: [] },
  { id: "exportPagesAsImages", label: "Export Pages as Images…", menu: "File", combos: [], needsDocument: true, needsDesktop: true },
  { id: "exportAsPdf", label: "Export as PDF…", menu: "File", combos: [], needsMarkdown: true, needsDesktop: true },
  { id: "compareWithFile", label: "Compare With File…", menu: "File", combos: [], needsDocument: true, markdown: true },
  { id: "overlayDrawings", label: "Overlay Drawings…", menu: "File", combos: [], needsDocument: true },
  { id: "exportComparison", label: "Export Comparison Report…", menu: "File", combos: [], needsComparison: true, needsPdfComparison: true },
  { id: "closeTab", label: "Close Tab", menu: "File", combos: ["mod+w"] },
  { id: "closeWindow", label: "Close Window", menu: "File", combos: ["mod+shift+w"], needsDesktop: true },
  { id: "save", label: "Save", menu: "File", combos: ["mod+s"], needsDocument: true, markdown: true },
  { id: "saveAs", label: "Save As…", menu: "File", combos: ["mod+shift+s"], needsDocument: true, markdown: true },
  { id: "saveAll", label: "Save All", menu: "File", combos: ["alt+mod+s"] },
  { id: "revealInFinder", label: revealLabel, menu: "File", combos: ["alt+mod+r"], needsDocument: true, markdown: true, needsDesktop: true },
  { id: "documentProperties", label: "Document Properties", menu: "File", combos: ["mod+d"], needsDocument: true },
  { id: "compressPdf", label: "Compress…", menu: "File", combos: [], needsDocument: true },
  { id: "recognizeText", label: "Recognize Text (OCR)…", menu: "File", combos: [], needsDocument: true, needsDesktop: true },
  { id: "setPassword", label: "Set Password…", menu: "File", combos: [], needsDocument: true },
  { id: "removePassword", label: "Remove Password", menu: "File", combos: [], needsDocument: true, needsProtection: true },
  { id: "print", label: "Print…", menu: "File", combos: ["mod+p"], needsDocument: true, markdown: true, needsPrinting: true },
  { id: "printPoster", label: "Print Poster…", menu: "File", combos: [], needsDocument: true, needsPrinting: true, needsDesktop: true },

  { id: "undo", label: "Undo", menu: "Edit", combos: ["mod+z"] },
  { id: "redo", label: "Redo", menu: "Edit", combos: ["mod+shift+z"] },
  { id: "find", label: "Find…", menu: "Edit", combos: ["mod+f"], needsDocument: true, markdown: true },
  { id: "findNext", label: "Find Next", menu: "Edit", combos: ["mod+g"], needsDocument: true, markdown: true },
  { id: "findPrevious", label: "Find Previous", menu: "Edit", combos: ["mod+shift+g"], needsDocument: true, markdown: true },
  { id: "useSelectionForFind", label: "Use Selection for Find", menu: "Edit", combos: ["mod+e"], needsDocument: true, markdown: true },

  { id: "commandPalette", label: "Command Palette…", menu: "View", combos: ["mod+shift+p"] },
  { id: "toggleSidebar", label: "Toggle Sidebar", menu: "View", combos: ["mod+b"], needsDocument: true, markdown: true },
  { id: "showPages", label: "Page Thumbnails", menu: "View", combos: ["mod+shift+e"], needsDocument: true },
  { id: "showOutline", label: "Outline", menu: "View", combos: ["mod+shift+o"], needsDocument: true, markdown: true },
  { id: "showMarkups", label: "Markups", menu: "View", combos: ["mod+shift+m"], needsDocument: true },
  { id: "showToolChest", label: "Tool Chest", menu: "View", combos: [], needsDocument: true },
  { id: "showAttachments", label: "Attachments", menu: "View", combos: [], needsDocument: true, needsAttachments: true },
  { id: "showLayers", label: "Layers", menu: "View", combos: [], needsDocument: true, needsLayers: true },
  { id: "toggleMarkdownSource", label: "Markdown Source", menu: "View", combos: ["mod+shift+v"], needsMarkdown: true },
  { id: "toggleDocumentMap", label: "Document Map", menu: "View", combos: ["alt+mod+b"] },
  { id: "actualSize", label: "Actual Size", menu: "View", combos: ["mod+0"], needsDocument: true, markdown: true },
  { id: "zoomIn", label: "Zoom In", menu: "View", combos: ["mod+=", "mod+shift+="], needsDocument: true, markdown: true },
  { id: "zoomOut", label: "Zoom Out", menu: "View", combos: ["mod+-"], needsDocument: true, markdown: true },
  { id: "fitWidth", label: "Fit Width", menu: "View", combos: ["mod+9"], needsDocument: true },
  { id: "fitPage", label: "Fit Page", menu: "View", combos: ["alt+mod+9"], needsDocument: true },
  { id: "rotateLeft", label: "Rotate View Left", menu: "View", combos: ["mod+l"], needsDocument: true },
  { id: "rotateRight", label: "Rotate View Right", menu: "View", combos: ["mod+r"], needsDocument: true },
  { id: "splitRight", label: "Split Right", menu: "View", combos: ["mod+\\"] },
  { id: "closeSplit", label: "Close Split", menu: "View", combos: ["mod+shift+\\"], needsSplit: true },
  { id: "compareSplitPanes", label: "Compare Split Panes", menu: "View", combos: [], needsSplit: true },
  { id: "swapComparison", label: "Swap Compared Sides", menu: "View", combos: [], needsComparison: true },
  { id: "toggleLinkedScroll", label: "Toggle Linked Scrolling", menu: "View", combos: [], needsComparison: true },
  { id: "endComparison", label: "End Comparison", menu: "View", combos: [], needsComparison: true },
  ...themeCommands,
  { id: "toggleDarkPages", label: "Dark Pages", menu: "View", combos: ["mod+shift+d"] },
  { id: "toggleInvertImages", label: "Invert Images in Dark Pages", menu: "View", combos: [] },
  { id: "scrollVertical", label: "Vertical Scrolling", menu: "View", combos: [], needsDocument: true },
  { id: "scrollHorizontal", label: "Horizontal Scrolling", menu: "View", combos: [], needsDocument: true },
  { id: "scrollWrapped", label: "Wrapped Scrolling", menu: "View", combos: [], needsDocument: true },
  { id: "scrollPage", label: "Page Scrolling", menu: "View", combos: [], needsDocument: true },
  { id: "spreadNone", label: "No Spreads", menu: "View", combos: [], needsDocument: true },
  { id: "spreadOdd", label: "Odd Spreads", menu: "View", combos: [], needsDocument: true },
  { id: "spreadEven", label: "Even Spreads", menu: "View", combos: [], needsDocument: true },
  { id: "toggleCaretBrowsing", label: "Caret Browsing", menu: "View", combos: ["F7"] },
  { id: "startSlideshow", label: "Start Slideshow", menu: "View", combos: ["F5"], needsDocument: true, needsDesktop: true },
  { id: "startSlideshowHere", label: "Start Slideshow from Current Page", menu: "View", combos: ["shift+F5"], needsDocument: true, needsDesktop: true },
  { id: "presentInWindow", label: "Present in Window", menu: "View", combos: [], needsDocument: true, needsDesktop: true },
  { id: "toggleFieldHighlights", label: "Highlight Form Fields", menu: "View", combos: [] },
  { id: "toggleFormScripts", label: "Run Form Scripts", menu: "View", combos: [] },

  { id: "previousPage", label: "Previous Page", menu: "Go", combos: ["alt+mod+ArrowUp", "p", "k"], needsDocument: true },
  { id: "nextPage", label: "Next Page", menu: "Go", combos: ["alt+mod+ArrowDown", "n", "j"], needsDocument: true },
  { id: "firstPage", label: "First Page", menu: "Go", combos: ["mod+ArrowUp", "Home"], needsDocument: true, markdown: true },
  { id: "lastPage", label: "Last Page", menu: "Go", combos: ["mod+ArrowDown", "End"], needsDocument: true, markdown: true },
  { id: "goToPage", label: "Go to Page…", menu: "Go", combos: ["ctrl+g"], needsDocument: true },
  { id: "goBack", label: "Go Back", menu: "Go", combos: ["ctrl+-"], needsDocument: true },
  { id: "goForward", label: "Go Forward", menu: "Go", combos: ["ctrl+shift+-"], needsDocument: true },
  { id: "nextField", label: "Next Form Field", menu: "Go", combos: [], needsDocument: true, needsForm: true },
  { id: "previousField", label: "Previous Form Field", menu: "Go", combos: [], needsDocument: true, needsForm: true },
  { id: "nextChange", label: "Next Change", menu: "Go", combos: ["alt+F5"], needsComparison: true },
  { id: "previousChange", label: "Previous Change", menu: "Go", combos: ["shift+alt+F5"], needsComparison: true },
  { id: "quickOpen", label: "Go to File…", menu: "Go", combos: ["alt+mod+p"] },

  { id: "toolSelect", label: "Select", menu: "Tools", combos: ["v"], needsDocument: true },
  { id: "toolHand", label: "Hand", menu: "Tools", combos: [], needsDocument: true },
  { id: "toolSelectMarkups", label: "Select Markups", menu: "Tools", combos: [], needsDocument: true },
  { id: "toolHighlight", label: "Highlight", menu: "Tools", combos: ["ctrl+mod+h", "h"], needsDocument: true },
  { id: "toolUnderline", label: "Underline", menu: "Tools", combos: [], needsDocument: true },
  { id: "toolStrikeout", label: "Strikethrough", menu: "Tools", combos: [], needsDocument: true },
  { id: "toolText", label: "Text Note", menu: "Tools", combos: ["ctrl+mod+t", "t"], needsDocument: true },
  { id: "toolDraw", label: "Draw", menu: "Tools", combos: ["ctrl+mod+p", "d"], needsDocument: true },
  { id: "toolComment", label: "Comments", menu: "Tools", combos: ["ctrl+mod+m", "c"], needsDocument: true },
  { id: "highlightSelection", label: "Highlight Selected Text", menu: "Tools", combos: [], needsDocument: true },
  { id: "underlineSelection", label: "Underline Selected Text", menu: "Tools", combos: [], needsDocument: true },
  { id: "strikeoutSelection", label: "Strike Through Selected Text", menu: "Tools", combos: [], needsDocument: true },
  { id: "commentSelection", label: "Comment on Selected Text", menu: "Tools", combos: ["alt+mod+m"], needsDocument: true },
  { id: "redact", label: "Redact…", menu: "Tools", combos: [], needsDocument: true },
  { id: "redactSelection", label: "Redact Selected Text", menu: "Tools", combos: [], needsDocument: true },
  { id: "shapeRectangle", label: "Rectangle", menu: "Tools", combos: [], needsDocument: true },
  { id: "shapeEllipse", label: "Ellipse", menu: "Tools", combos: [], needsDocument: true },
  { id: "shapeCloud", label: "Cloud", menu: "Tools", combos: [], needsDocument: true },
  { id: "shapeLine", label: "Line", menu: "Tools", combos: [], needsDocument: true },
  { id: "shapeArrow", label: "Arrow", menu: "Tools", combos: [], needsDocument: true },
  { id: "toolStamp", label: "Stamps…", menu: "Tools", combos: [], needsDocument: true },
  { id: "measureLength", label: "Measure Length", menu: "Tools", combos: [], needsDocument: true },
  { id: "measurePath", label: "Measure Path", menu: "Tools", combos: [], needsDocument: true },
  { id: "measureArea", label: "Measure Area", menu: "Tools", combos: [], needsDocument: true },
  { id: "measureAngle", label: "Measure Angle", menu: "Tools", combos: [], needsDocument: true },
  { id: "measureVolume", label: "Measure Volume", menu: "Tools", combos: [], needsDocument: true },
  { id: "measureFill", label: "Measure Area with Dynamic Fill", menu: "Tools", combos: [], needsDocument: true },
  { id: "saveAsTool", label: "Save as Tool…", menu: "Tools", combos: [], needsDocument: true },
  { id: "addToToolChest", label: "Add Markup to Tool Chest…", menu: "Tools", combos: [], needsDocument: true },
  { id: "alignLeft", label: "Align Left", menu: "Tools", group: "Markups", combos: [], needsDocument: true },
  { id: "alignCenter", label: "Align Center", menu: "Tools", group: "Markups", combos: [], needsDocument: true },
  { id: "alignRight", label: "Align Right", menu: "Tools", group: "Markups", combos: [], needsDocument: true },
  { id: "alignTop", label: "Align Top", menu: "Tools", group: "Markups", combos: [], needsDocument: true },
  { id: "alignMiddle", label: "Align Middle", menu: "Tools", group: "Markups", combos: [], needsDocument: true },
  { id: "alignBottom", label: "Align Bottom", menu: "Tools", group: "Markups", combos: [], needsDocument: true },
  { id: "distributeHorizontally", label: "Distribute Horizontally", menu: "Tools", group: "Markups", combos: [], needsDocument: true },
  { id: "distributeVertically", label: "Distribute Vertically", menu: "Tools", group: "Markups", combos: [], needsDocument: true },
  { id: "exportToolChest", label: "Export Tool Chest…", menu: "Tools", combos: [], needsDesktop: true },
  { id: "importToolChest", label: "Import Tool Chest…", menu: "Tools", combos: [], needsDesktop: true },
  { id: "copyMarkups", label: "Copy Markups", menu: "Tools", combos: [], needsDocument: true },
  { id: "copyMarkupSummary", label: "Copy Markup Summary", menu: "Tools", combos: [], needsDocument: true },
  { id: "exportMarkups", label: "Export Markups…", menu: "Tools", combos: [], needsDocument: true, needsDesktop: true },
  { id: "exportMarkupSummary", label: "Export Markup Summary…", menu: "Tools", combos: [], needsDocument: true, needsDesktop: true },
  { id: "addImage", label: "Add Image…", menu: "Tools", combos: ["ctrl+mod+i"], needsDocument: true },
  { id: "sign", label: "Sign…", menu: "Tools", combos: ["ctrl+mod+s"], needsDocument: true },
  { id: "newSignature", label: "New Signature…", menu: "Tools", combos: [], needsDocument: true },
  { id: "signDigitally", label: "Sign Digitally…", menu: "Tools", combos: [], needsDocument: true, needsDigitalSigning: true },
  { id: "certifyDocument", label: "Certify Document…", menu: "Tools", combos: [], needsDocument: true, needsDigitalSigning: true },
  { id: "addValidationData", label: "Add Validation Data", menu: "Tools", combos: [], needsDocument: true, needsDigitalSigning: true },
  { id: "sealWithTimestamp", label: "Seal with Timestamp", menu: "Tools", combos: [], needsDocument: true, needsDigitalSigning: true },
  { id: "markCheck", label: "Checkmark", menu: "Tools", combos: [], needsDocument: true },
  { id: "markCross", label: "Cross", menu: "Tools", combos: [], needsDocument: true },
  { id: "markDot", label: "Dot", menu: "Tools", combos: [], needsDocument: true },
  { id: "markDate", label: "Today's Date", menu: "Tools", combos: [], needsDocument: true },
  { id: "resetForm", label: "Reset Form", menu: "Tools", combos: [], needsDocument: true, needsForm: true },
  { id: "flattenForm", label: "Flatten Form", menu: "Tools", combos: [], needsDocument: true, needsForm: true },

  { id: "insertPages", label: "Insert Pages from File…", menu: "Pages", combos: ["alt+mod+i"], needsDocument: true },
  { id: "rotatePagesLeft", label: "Rotate Pages Left", menu: "Pages", combos: [], needsDocument: true },
  { id: "rotatePagesRight", label: "Rotate Pages Right", menu: "Pages", combos: [], needsDocument: true },
  { id: "cropPages", label: "Crop Pages…", menu: "Pages", combos: [], needsDocument: true },
  { id: "deletePages", label: "Delete Pages", menu: "Pages", combos: [], needsDocument: true },
  { id: "extractPages", label: "Extract Pages to New Tab", menu: "Pages", combos: [], needsDocument: true },
  { id: "exportSelectedPagesAsImages", label: "Export Selected Pages as Images…", menu: "Pages", combos: [], needsDocument: true, needsDesktop: true },
  { id: "printSelectedPages", label: "Print Selected Pages…", menu: "Pages", combos: [], needsDocument: true, needsPrinting: true },
  { id: "pageLabels", label: "Page Labels…", menu: "Pages", combos: [], needsDocument: true },
  { id: "setScale", label: "Set Scale…", menu: "Pages", combos: [], needsDocument: true },

  { id: "managePlugins", label: "Manage Plugins…", menu: "Plugins", combos: [], needsDesktop: true },
  { id: "installPlugin", label: "Install Plugin…", menu: "Plugins", combos: [], needsDesktop: true },
  { id: "loadPluginFolder", label: "Load Plugin from Folder…", menu: "Plugins", combos: [], needsDesktop: true },
  { id: "reloadPlugins", label: "Reload Plugins from Folders", menu: "Plugins", combos: [], needsDesktop: true },
  { id: "nextTab", label: "Show Next Tab", menu: "Window", combos: ["mod+shift+]", "ctrl+Tab"] },
  { id: "previousTab", label: "Show Previous Tab", menu: "Window", combos: ["mod+shift+[", "ctrl+shift+Tab"] },
  { id: "focusLeftPane", label: "Focus Left Pane", menu: "Window", combos: ["alt+mod+ArrowLeft"], needsSplit: true },
  { id: "focusRightPane", label: "Focus Right Pane", menu: "Window", combos: ["alt+mod+ArrowRight"], needsSplit: true },
  { id: "moveTabLeft", label: "Move Tab to Left Pane", menu: "Window", combos: ["ctrl+mod+ArrowLeft"], needsSplit: true },
  { id: "moveTabRight", label: "Move Tab to Right Pane", menu: "Window", combos: ["ctrl+mod+ArrowRight"] },
  { id: "moveTabToNewWindow", label: "Move Tab to New Window", menu: "Window", combos: ["alt+mod+n"], needsDesktop: true },
  ...tabCommands,

  { id: "keyboardShortcuts", label: "Keyboard Shortcuts", menu: "Help", combos: ["mod+k", "mod+/"], needsDesktop: true },
  { id: "whatsNew", label: "What's New", menu: "Help", combos: [] },
  { id: "openGitHub", label: "Clumsy on GitHub", menu: "Help", combos: [] },
  { id: "reportIssue", label: "Report an Issue…", menu: "Help", combos: [] },

  { id: "escape", label: "Close Find / Back to Select", menu: null, combos: ["Escape"] },
];

export const commandById = new Map(commands.map((command) => [command.id, command]));

export type CommandContext = {
  hasDocument: boolean;
  hasMarkdown?: boolean;
  hasForm?: boolean;
  isProtected?: boolean;
  hasAttachments?: boolean;
  hasLayers?: boolean;
  split: boolean;
  comparing: boolean;
  comparingPdf?: boolean;
  canPrint?: boolean;
  canSignDigitally?: boolean;
  desktopShell?: boolean;
  canSetDefaultApp?: boolean;
};

export type PlatformAbilities = Pick<CommandContext, "canPrint" | "canSignDigitally" | "desktopShell" | "canSetDefaultApp">;

export const platformSupports = (command: Command, { canPrint = false, canSignDigitally = false, desktopShell = true, canSetDefaultApp = false }: PlatformAbilities) =>
  (!command.needsPrinting || canPrint) && (!command.needsDigitalSigning || canSignDigitally) && (!command.needsDesktop || desktopShell) &&
  (!command.needsDefaultApp || canSetDefaultApp);

export function documentAvailable(command: Command, { hasDocument, hasMarkdown = false }: Pick<CommandContext, "hasDocument" | "hasMarkdown">) {
  if (command.needsMarkdown) {
    return hasMarkdown;
  }
  return !command.needsDocument || hasDocument || (hasMarkdown && !!command.markdown);
}

export type ContentContext = Pick<CommandContext, "hasForm" | "isProtected" | "hasAttachments" | "hasLayers">;

export const needsContent = (command: Command) => !!(command.needsForm || command.needsProtection || command.needsAttachments || command.needsLayers);

export const contentAvailable = (command: Command, { hasForm, isProtected, hasAttachments, hasLayers }: ContentContext) =>
  (!command.needsForm || !!hasForm) && (!command.needsProtection || !!isProtected) && (!command.needsAttachments || !!hasAttachments) && (!command.needsLayers || !!hasLayers);

export function commandAvailable(command: Command, context: CommandContext) {
  return (
    documentAvailable(command, context) &&
    (context.split || !command.needsSplit) &&
    (context.comparing || !command.needsComparison) &&
    (!!context.comparingPdf || !command.needsPdfComparison) &&
    contentAvailable(command, context) &&
    platformSupports(command, context)
  );
}

const MODIFIERS = ["ctrl", "shift", "alt", "mod"] as const;

const codeKeys: Record<string, string> = {
  Equal: "=",
  Minus: "-",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Slash: "/",
};

export type KeyInput = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"> & { code?: string };

function keyName(event: KeyInput) {
  const code = event.code ?? "";
  if (/^Key[A-Z]$/.test(code)) {
    return code.slice(3).toLowerCase();
  }
  if (/^Digit\d$/.test(code)) {
    return code.slice(5);
  }
  if (codeKeys[code]) {
    return codeKeys[code];
  }
  return event.key.length === 1 ? event.key.toLowerCase() : event.key;
}

export function comboFromEvent(event: KeyInput, isMac: boolean) {
  const pressed = {
    ctrl: isMac ? event.ctrlKey : false,
    shift: event.shiftKey,
    alt: event.altKey,
    mod: isMac ? event.metaKey : event.ctrlKey,
  };
  if (!isMac && event.metaKey) {
    return null;
  }
  return [...MODIFIERS.filter((modifier) => pressed[modifier]), keyName(event)].join("+");
}

function normalize(combo: string) {
  const parts = combo.split("+");
  const key = parts.pop()!;
  const mods = new Set(parts);
  return [...MODIFIERS.filter((modifier) => mods.has(modifier)), key].join("+");
}

const comboIndex = new Map<string, CommandId>();
for (const command of commands) {
  for (const combo of command.combos) {
    comboIndex.set(normalize(combo), command.id);
  }
}

export function isPlainCombo(combo: string) {
  return !MODIFIERS.some((modifier) => normalize(combo).startsWith(`${modifier}+`));
}

const isFunctionKey = (combo: string) => /^F\d{1,2}$/.test(normalize(combo).split("+").pop()!);

const caretKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);
const caretModifiers = new Set(["", "mod", "alt"]);

export function movesCaret(combo: string) {
  const parts = normalize(combo).split("+");
  const key = parts.pop()!;
  return caretKeys.has(key) && caretModifiers.has(parts.filter((part) => part !== "shift").join("+"));
}

export function resolveCommand(event: KeyInput, isMac: boolean, isTyping: boolean, inCaretField = isTyping): CommandId | null {
  const combo = comboFromEvent(event, isMac);
  if (!combo) {
    return null;
  }
  const id = comboIndex.get(combo) ?? null;
  if (!id || id === "escape") {
    return id;
  }
  return (isTyping && isPlainCombo(combo)) || (inCaretField && movesCaret(combo)) ? null : id;
}

const acceleratorKeys: Record<string, string> = {
  "=": "Equal",
  "-": "Minus",
  "\\": "Backslash",
  "[": "BracketLeft",
  "]": "BracketRight",
  "/": "Slash",
};

export function acceleratorFor(combo: string) {
  if (isPlainCombo(combo) && !isFunctionKey(combo)) {
    return null;
  }
  const parts = normalize(combo).split("+");
  const key = parts.pop()!;
  const names: Record<string, string> = { ctrl: "Ctrl", shift: "Shift", alt: "Alt", mod: "CmdOrCtrl" };
  return [...parts.map((part) => names[part]), acceleratorKeys[key] ?? (key.length === 1 ? key.toUpperCase() : key)].join("+");
}

const macSymbols: Record<string, string> = { ctrl: "⌃", alt: "⌥", shift: "⇧", mod: "⌘" };
const keySymbols: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Tab: "⇥",
  Escape: "Esc",
};

export function displayCombo(combo: string, isMac: boolean) {
  const parts = normalize(combo).split("+");
  const key = parts.pop()!;
  const label = keySymbols[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  if (isMac) {
    const order = ["ctrl", "alt", "shift", "mod"];
    return `${order.filter((modifier) => parts.includes(modifier)).map((modifier) => macSymbols[modifier]).join("")}${label}`;
  }
  const names: Record<string, string> = { ctrl: "Ctrl", shift: "Shift", alt: "Alt", mod: "Ctrl" };
  return [...parts.map((part) => names[part]), label].join("+");
}

export function shortcutFor(id: CommandId, isMac: boolean) {
  const combo = commandById.get(id)?.combos[0];
  return combo ? displayCombo(combo, isMac) : null;
}

export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}
