import { useEffect, useRef, useState } from "react";
import { AboutDialog, type AboutRequest, type AboutTab } from "./components/AboutDialog";
import { CompressDialog } from "./components/CompressDialog";
import { OverlayDialog } from "./components/OverlayDialog";
import { OcrDialog } from "./components/OcrDialog";
import { ExportImagesDialog } from "./components/ExportImagesDialog";
import { PosterDialog } from "./components/PosterDialog";
import { PrintProgressDialog } from "./components/PrintProgressDialog";
import { PresenterView } from "./components/PresenterView";
import { SlideshowStart } from "./components/SlideshowStart";
import { PaneGrid } from "./components/PaneGrid";
import { PasswordDialog } from "./components/PasswordDialog";
import { QuickPick } from "./components/QuickPick";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { SignDigitallyDialog } from "./components/SignDigitallyDialog";
import { StampPicker } from "./components/StampPicker";
import { ToolChestList } from "./components/ToolChestList";
import { ToolSheet } from "./components/ToolSheet";
import { withoutToolChests } from "./lib/toolChestStore";
import { PluginSheets } from "./components/PluginSheets";
import { usePlugins } from "./hooks/usePlugins";
import { withoutPlugins } from "./lib/pluginFiles";
import { isPluginCommandId, menuGroups, paletteEntries } from "./lib/plugins/registry";
import { sourceEntries } from "./lib/plugins/sources";
import type { SidebarTab } from "./components/Sidebar";
import { TabContents } from "./components/TabContents";
import { UpdateDialog } from "./components/UpdateDialog";
import { Toolbar } from "./components/Toolbar";
import { useAppMenu } from "./hooks/useAppMenu";
import { useComparison } from "./hooks/useComparison";
import { useEditorOptions } from "./hooks/useEditorOptions";
import { useExternalChanges } from "./hooks/useExternalChanges";
import { useFormControls } from "./hooks/useFormControls";
import { useCompress } from "./hooks/useCompress";
import { useOverlay } from "./hooks/useOverlay";
import { useOcr } from "./hooks/useOcr";
import { useImageExport } from "./hooks/useImageExport";
import { usePrint } from "./hooks/usePrint";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useMarkdownCommands } from "./hooks/useMarkdownCommands";
import { usePageEdits } from "./hooks/usePageEdits";
import { useSaveAll, useSaveDocument, useWriteAndReload } from "./hooks/useSaveDocument";
import { useSignDigitally } from "./hooks/useSignDigitally";
import { useSlideshow } from "./hooks/useSlideshow";
import { requestDefaultApp, useDefaultAppPrompt } from "./hooks/useDefaultAppPrompt";
import { usePasswordPrompts } from "./hooks/usePasswordPrompts";
import { useUpdateInstall } from "./hooks/useUpdateInstall";
import { useUpdatePrompt } from "./hooks/useUpdatePrompt";
import { useQuickPick } from "./hooks/useQuickPick";
import { useTheme } from "./hooks/useTheme";
import { useRecentFiles } from "./hooks/useRecentFiles";
import { useRestartSession } from "./hooks/useRestartSession";
import { useTabMenu } from "./hooks/useTabMenu";
import { useTabTransfer } from "./hooks/useTabTransfer";
import { useMarkupControls } from "./hooks/useMarkupControls";
import { useToolbarTools } from "./hooks/useToolbarTools";
import { useViewControls } from "./hooks/useViewControls";
import { useWorkspace } from "./hooks/useWorkspace";
import { hasCaret, moveCaretToEdge, selectContents } from "./lib/caret";
import { commandById, documentAvailable, isTypingTarget, shortcutFor, themeOfCommand, type CommandId } from "./lib/commands";
import { openDocumentWindow, requestRestart } from "./lib/documentWindows";
import { sidebarFits } from "./lib/drawer";
import { dropTargetAt, showDropTarget } from "./lib/dropTarget";
import { pickImage } from "./lib/imageFiles";
import { canPresent } from "./lib/slideshowWindows";
import {
  canPrint,
  canSetDefaultApp,
  canSignDigitally,
  clearRecentFiles,
  closeWindow,
  hasOverlayTitlebar,
  usesMacKeys,
  isMobile,
  onCloseRequested,
  onFileDrop,
  onFullscreenChange,
  onOpenedFiles,
  onShowDocument,
  openExternal,
  pickDocument,
  readDocumentFromPath,
  removeRecentFile,
  reportDocuments,
  requestQuit,
  revealInFinder,
  setWindowTitle,
  confirmDiscard,
} from "./lib/platform";
import { usePersistentState } from "./lib/preferences";
import { createPaneId, createStartTab, isFileTab, isModified, tabItemFor } from "./lib/tabs";
import * as ws from "./lib/workspace";
import { repoUrl } from "./lib/updates";

export default function App() {
  const workspaceApi = useWorkspace();
  const {
    workspace,
    snapshots,
    markdownSnapshots,
    workspaceRef,
    activeHandle,
    activeMarkdown,
    setHandle,
    setMarkdownHandle,
    hasUnsavedChanges,
    update,
    selectTab,
    newTab,
    closeTab,
    openSource,
    takeClosedTab,
    showPath,
    handleLoaded,
    handleFailed,
    handleSnapshot,
    handleMarkdownSnapshot,
    moveTab,
  } = workspaceApi;
  const markdown = useMarkdownCommands(workspaceApi);
  const pageEdits = usePageEdits(workspaceApi);
  const { moveTabToWindow, tearOffTab } = useTabTransfer(workspaceApi, pageEdits.settled);
  useRestartSession(workspaceApi, pageEdits.settled);
  useExternalChanges(workspaceApi);
  const save = useSaveDocument(workspaceApi, pageEdits.settled, pageEdits.unredactedVersions);
  const imageExport = useImageExport(workspaceApi, pageEdits.settled);
  const compress = useCompress(workspaceApi, pageEdits);
  const overlay = useOverlay(workspaceApi, pageEdits);
  const ocr = useOcr(workspaceApi, pageEdits);
  const printing = usePrint(workspaceApi, pageEdits.settled);
  const signing = useSignDigitally(workspaceApi, pageEdits.settled, useWriteAndReload(workspaceApi));
  const slideshow = useSlideshow(workspaceApi, pageEdits.settled, (id) => runCommandRef.current(id));
  const pageEditsRef = useRef(pageEdits);
  pageEditsRef.current = pageEdits;
  const passwords = usePasswordPrompts();
  useDefaultAppPrompt();
  const updatePrompt = useUpdatePrompt();
  const updateInstall = useUpdateInstall();

  const [dropHover, setDropHover] = useState<"open" | "insert" | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = usePersistentState("clumsy.sidebar", sidebarFits());
  const [sidebarTab, setSidebarTab] = usePersistentState<SidebarTab>("clumsy.sidebarTab", "thumbnails");
  const showSidebar = (tab: SidebarTab) => {
    setSidebarOpen(true);
    setSidebarTab(tab);
  };
  const comparison = useComparison(workspaceApi, () => showSidebar("changes"));
  const [documentMap, setDocumentMap] = usePersistentState("clumsy.documentMap", true);
  const [darkPagesPreference, setDarkPagesPreference] = usePersistentState<"auto" | "on" | "off">("clumsy.darkPages", "auto");
  const [darkPagesImages, setDarkPagesImages] = usePersistentState<"keep" | "invert">("clumsy.darkPagesImages", "keep");
  const [infoSheet, setInfoSheet] = useState<({ kind: "about" } & AboutRequest) | { kind: "shortcuts" } | null>(null);
  const { recentFiles, openRecent } = useRecentFiles(openSource);
  const activeViewer = () => activeHandle()?.viewer;
  const viewControls = useViewControls(activeViewer);
  const forms = useFormControls(activeViewer, (id) => runCommandRef.current(id));
  const theme = useTheme();
  const darkPages = darkPagesPreference === "on" || (darkPagesPreference === "auto" && theme.base === "dark");

  const activeTab = ws.focusedTab(workspace);
  const plugins = usePlugins(workspaceApi, pageEdits.settled, activeTab.id);
  const pluginsRef = useRef(plugins);
  pluginsRef.current = plugins;
  const activeSnapshot = activeTab.kind === "document" ? snapshots[activeTab.id] : undefined;
  const hasDocument = !!activeSnapshot?.loaded;
  const hasForm = hasDocument && !!activeSnapshot?.hasForm;
  const isProtected = hasDocument && activeTab.kind === "document" && !!activeTab.protection;
  const contents = { hasAttachments: hasDocument && !!activeSnapshot?.hasAttachments, hasLayers: hasDocument && !!activeSnapshot?.hasLayers };
  const markdownSnapshot = activeTab.kind === "markdown" ? markdownSnapshots[activeTab.id] : undefined;
  const hasMarkdown = !!markdownSnapshot;
  const allSnapshots = { ...snapshots, ...markdownSnapshots };
  const findOpen = !!(activeSnapshot?.findOpen || markdownSnapshot?.findOpen);
  const viewMenuState = viewControls.menuState(hasDocument ? activeSnapshot : undefined);
  const editorOptions = useEditorOptions(activeViewer, activeSnapshot);

  const openSourceRef = useRef(openSource);
  openSourceRef.current = openSource;

  const markupControls = useMarkupControls(activeViewer, activeSnapshot, { runCommand: (id, options) => runCommandRef.current(id, options), showMarkups: () => showSidebar("markups"), showToolChest: () => showSidebar("toolChest"), editorParams: () => editorOptions.remembered, documentName: () => ("name" in activeTab ? activeTab.name : "Document") });
  const tools = useToolbarTools(activeViewer, activeSnapshot, editorOptions, markupControls, (id) => runCommandRef.current(id));

  const toggleFind = () => {
    const handle = hasMarkdown ? activeMarkdown() : hasDocument ? activeHandle() : undefined;
    if (findOpen) {
      handle?.closeFind();
    } else {
      handle?.openFind();
    }
  };

  const windowTitle = isFileTab(activeTab) ? `${activeTab.name}${isModified(activeTab, allSnapshots) ? " — Edited" : ""}` : "Clumsy";

  useEffect(() => {
    setWindowTitle(windowTitle);
  }, [windowTitle]);

  const documentTabs = ws.orderedTabs(workspace).filter(isFileTab);
  const openPaths = documentTabs.flatMap((tab) => (tab.path ? [tab.path] : []));
  const unsavedNames = documentTabs.filter((tab) => isModified(tab, allSnapshots)).map((tab) => tab.name);
  const documentReport = JSON.stringify([openPaths, unsavedNames]);

  useEffect(() => {
    const [paths, unsaved] = JSON.parse(documentReport) as [string[], string[]];
    reportDocuments(paths, unsaved);
  }, [documentReport]);

  useEffect(() => {
    const modifiedNames = () =>
      ws.orderedTabs(workspaceRef.current).flatMap((tab) => (isFileTab(tab) && hasUnsavedChanges(tab) ? [tab.name] : []));
    const cleanups: Array<Promise<() => void>> = [
      onOpenedFiles(async (paths) => {
        for (const path of paths) {
          await openSourceRef.current(readDocumentFromPath(path));
        }
      }),
      onFileDrop(
        (files, point) => {
          void pluginsRef.current.dropped(files);
          pageEditsRef.current.dropFiles(withoutPlugins(withoutToolChests(files)), point);
        },
        (point) => {
          const target = point && dropTargetAt(point);
          showDropTarget(target);
          setDropHover(point ? (target ? "insert" : "open") : null);
        },
      ),
      onFullscreenChange(setFullscreen),
      onShowDocument(showPath),
      onCloseRequested(() => modifiedNames().length > 0, modifiedNames),
    ];
    return () => {
      cleanups.forEach((cleanup) => cleanup.then((dispose) => dispose()));
    };
  }, []);

  const saveAll = useSaveAll(workspaceApi, save);

  const quickPick = useQuickPick({
    hasDocument,
    hasMarkdown,
    hasForm,
    isProtected,
    ...contents,
    split: workspace.panes.length > 1,
    comparing: comparison.comparing,
    comparingPdf: comparison.comparingPdf,
    canPrint,
    canSignDigitally,
    desktopShell: !isMobile,
    canSetDefaultApp,
    documentMapAvailable: viewMenuState.documentMapAvailable,
    isMac: usesMacKeys,
    tabs: documentTabs.map((tab) => ({ id: tab.id, name: tab.name, path: tab.path })),
    recent: recentFiles ?? [],
    pages: hasDocument && activeSnapshot ? { labels: activeSnapshot.pageLabels, count: activeSnapshot.pagesCount } : null,
    onCommand: (id) => runCommandRef.current(id),
    onGoToPage: (page) => activeViewer()?.goToPage(page, true),
    onShowTab: selectTab,
    onOpenRecent: openRecent,
    onArmTool: (id) => markupControls.chest.armById(id),
    pluginItems: [...paletteEntries(plugins.commands, activeTab.kind), ...sourceEntries(plugins.sources.list)],
    onPluginCommand: (id) => void plugins.run(id),
    onPreviewTheme: theme.preview,
  });

  const passwordFor = async (name: string, incorrect: boolean, tabId: string) => {
    for (;;) {
      const password = await passwords.requestPassword(name, incorrect);
      const tab = workspaceRef.current.tabs[tabId];
      if (password !== null || !isFileTab(tab) || !tab.carriedChanges || (await confirmDiscard([tab.name]))) {
        return password;
      }
    }
  };

  const editingCommand = (name: "undo" | "redo") => {
    if (markdown.editingCommand(name)) {
      return;
    }
    if (isTypingTarget(document.activeElement)) {
      document.execCommand(name);
    } else if (!pageEdits.stepHistory(name)) {
      activeHandle()?.viewer.editingAction(name);
    }
  };

  const openAbout = (tab: AboutTab, check = false) => setInfoSheet({ kind: "about", tab, check, token: Date.now() });

  const quitApp = async (restart: boolean) => {
    const tabs = ws.orderedTabs(workspaceRef.current).filter(isFileTab);
    const unsaved = tabs.filter((tab) => hasUnsavedChanges(tab)).map((tab) => tab.name);
    await reportDocuments(tabs.flatMap((tab) => (tab.path ? [tab.path] : [])), unsaved);
    await (restart ? requestRestart() : requestQuit());
  };

  const runCommand = (id: CommandId, { fromMenu = false, pages }: { fromMenu?: boolean; pages?: number[] } = {}) => {
    if (slideshow.intercept(id)) {
      return;
    }
    if (isPluginCommandId(id)) {
      void plugins.run(id);
      return;
    }
    const themeChoice = themeOfCommand(id);
    if (themeChoice) {
      theme.choose(themeChoice);
      return;
    }
    const handle = activeHandle();
    const command = commandById.get(id);
    if (command && !documentAvailable(command, { hasDocument: hasDocument && !!handle, hasMarkdown })) {
      return;
    }
    if (markdown.runMarkdownCommand(id, fromMenu)) {
      return;
    }
    if (pageEdits.runPageCommand(id, pages) || comparison.runCompareCommand(id) || viewControls.runViewCommand(id) || forms.runFormCommand(id) || markupControls.runMarkupCommand(id) || imageExport.runExportCommand(id, pages) || compress.runCompressCommand(id) || overlay.runOverlayCommand(id) || ocr.runOcrCommand(id, pages) || printing.runPrintCommand(id, pages) || signing.runSigningCommand(id) || slideshow.runShowCommand(id, pages)) {
      return;
    }
    if (fromMenu && (id === "firstPage" || id === "lastPage") && hasCaret(document.activeElement)) {
      moveCaretToEdge(document.activeElement, id === "firstPage");
      return;
    }
    const viewer = handle?.viewer;
    const tabIndex = /^tab(\d)$/.exec(id)?.[1];
    if (tabIndex) {
      update((current) => ws.selectTabAt(current, Number(tabIndex) - 1));
      return;
    }
    const actions: Partial<Record<CommandId, () => void>> = {
      about: () => openAbout("about"),
      managePlugins: plugins.manage,
      installPlugin: () => plugins.install(),
      loadPluginFolder: plugins.loadFolder,
      reloadPlugins: plugins.reload,
      checkUpdates: () => openAbout("about", true),
      makeDefault: () => requestDefaultApp(),
      makeDefaultMarkdown: () => requestDefaultApp("markdown"),
      newTab: () => newTab(),
      reopenClosedTab: () => {
        const closed = takeClosedTab();
        if (closed) {
          openSource(readDocumentFromPath(closed.path), { view: closed.view });
        }
      },
      newWindow: () => openDocumentWindow(null),
      moveTabToNewWindow: () => moveTabToWindow(ws.focusedTab(workspaceRef.current).id, {}),
      open: () => openSource(pickDocument()),
      closeTab: () => (infoSheet ? setInfoSheet(null) : markupControls.picker.open ? markupControls.picker.onClose() : closeTab(ws.focusedTab(workspaceRef.current).id)),
      quit: () => quitApp(false),
      closeWindow: () => (infoSheet ? setInfoSheet(null) : markupControls.picker.open ? markupControls.picker.onClose() : closeWindow()),
      save: () => save(false),
      saveAs: () => save(true),
      saveAll: () => saveAll(),
      revealInFinder: () => isFileTab(activeTab) && activeTab.path && revealInFinder(activeTab.path),
      undo: () => editingCommand("undo"),
      redo: () => editingCommand("redo"),
      find: () => handle?.openFind(),
      findNext: () => handle?.findAgain(false),
      findPrevious: () => handle?.findAgain(true),
      useSelectionForFind: () => {
        const selection = window.getSelection()?.toString().trim();
        if (selection) {
          handle?.openFind(selection);
        }
      },
      toggleSidebar: () => setSidebarOpen((open) => !open),
      showPages: () => showSidebar("thumbnails"),
      showOutline: () => showSidebar("outline"),
      showAttachments: () => showSidebar("attachments"),
      showLayers: () => showSidebar("layers"),
      documentProperties: () => showSidebar("info"),
      toggleDocumentMap: () => viewMenuState.documentMapAvailable && setDocumentMap((shown) => !shown),
      actualSize: () => viewer?.setZoom(1),
      zoomIn: () => viewer?.zoom(1),
      zoomOut: () => viewer?.zoom(-1),
      fitWidth: () => viewer?.setZoom("page-width"),
      fitPage: () => viewer?.setZoom("page-fit"),
      rotateLeft: () => viewer?.rotate(-1),
      rotateRight: () => viewer?.rotate(1),
      toggleDarkPages: () => setDarkPagesPreference(darkPages ? "off" : "on"),
      toggleInvertImages: () => setDarkPagesImages((current) => (current === "keep" ? "invert" : "keep")),
      previousPage: () => viewer?.stepPage(-1),
      nextPage: () => viewer?.stepPage(1),
      firstPage: () => viewer?.goToPage(1, true),
      lastPage: () => viewer?.goToPage(activeSnapshot?.pagesCount ?? 1, true),
      goToPage: () => document.querySelector<HTMLInputElement>(".page-nav input")?.focus(),
      quickOpen: () => quickPick.toggle("quickOpen"),
      commandPalette: () => quickPick.toggle("palette"),
      toolSelect: () => viewer?.setTool("select"),
      toolText: () => viewer?.setTool("text"),
      toolDraw: () => viewer?.setTool("draw"),
      addImage: () => {
        pickImage().then((file) => file && activeHandle()?.viewer.addImage(file));
      },
      toolComment: () => {
        showSidebar("comments");
        viewer?.setTool("comment");
      },
      sign: () => viewer?.sign(),
      newSignature: () => viewer?.sign(true),
      highlightSelection: () => viewer?.editingAction("highlightSelection"),
      commentSelection: () => viewer?.editingAction("commentSelection"),
      nextTab: () => update((current) => ws.cycleTabs(current, 1)),
      previousTab: () => update((current) => ws.cycleTabs(current, -1)),
      splitRight: () => {
        if (isFileTab(activeTab) && activeTab.path) {
          openSource(readDocumentFromPath(activeTab.path), { split: true, view: activeTab.kind === "markdown" ? workspaceApi.viewStateOf(activeTab) : undefined });
        } else {
          update((current) => ws.splitWithTab(current, createStartTab(), createPaneId()));
        }
      },
      closeSplit: () => update(ws.closeSplit),
      focusLeftPane: () => update((current) => ws.focusAdjacentPane(current, -1)),
      focusRightPane: () => update((current) => ws.focusAdjacentPane(current, 1)),
      moveTabLeft: () => update((current) => ws.moveTabToAdjacentPane(current, -1, createPaneId())),
      moveTabRight: () => update((current) => ws.moveTabToAdjacentPane(current, 1, createPaneId())),
      keyboardShortcuts: () => setInfoSheet(infoSheet?.kind === "shortcuts" ? null : { kind: "shortcuts" }),
      whatsNew: () => openAbout("changelog"),
      openGitHub: () => openExternal(repoUrl),
      reportIssue: () => openExternal(`${repoUrl}/issues/new`),
    };
    actions[id]?.();
  };

  const runCommandRef = useRef(runCommand);
  runCommandRef.current = runCommand;

  const openAppMenu = useAppMenu(
    { onCommand: (id) => runCommand(id, { fromMenu: true }), onOpenRecent: openRecent, onPluginCommand: (id) => void plugins.run(id) },
    {
      hasDocument,
      hasMarkdown,
      markdownSource: markdownSnapshot?.mode === "source",
      split: workspace.panes.length > 1,
      comparing: comparison.comparing,
      comparingPdf: comparison.comparingPdf,
      documentMap,
      darkPages,
      invertImages: darkPagesImages === "invert",
      hasForm,
      isProtected,
      ...contents,
      fieldHighlights: forms.fieldHighlights, formScripts: forms.formScripts, theme: theme.choice,
      ...viewMenuState,
    },
    recentFiles,
    { groups: menuGroups(plugins.commands), kind: activeTab.kind, sources: plugins.sources.list.map(({ id, label }) => ({ id, label })) },
  );

  useKeyboardShortcuts(usesMacKeys, (id) => runCommandRef.current(id), (typing) => {
    if (markdownSnapshot?.findOpen) {
      activeMarkdown()?.closeFind();
    } else if (activeSnapshot?.findOpen) {
      activeHandle()?.closeFind();
    } else if (!typing && hasDocument && activeSnapshot?.tool !== "select") {
      activeHandle()?.viewer.setTool("select");
    }
  }, () => {
    if (hasMarkdown) {
      activeMarkdown()?.selectAll();
    } else {
      selectContents(activeHandle()?.viewer.containerRef.current);
    }
  });

  const openTabMenu = useTabMenu(workspaceApi, { onCommand: (id) => runCommandRef.current(id), onCompare: comparison.compareTabs, onPluginCommand: (id, tabId) => void plugins.run(id, tabId) });
  const tabItems = Object.fromEntries(Object.values(workspace.tabs).map((tab) => [tab.id, tabItemFor(tab, allSnapshots)]));

  const viewer = activeHandle()?.viewer;

  return (
    <div className={`app${dropHover ? " dragging" : ""}${forms.fieldHighlights ? "" : " hide-field-highlights"}${darkPages ? " dark-pages" : ""}${darkPagesImages === "keep" ? " keep-images" : ""}`}>
      <PaneGrid
        panes={workspace.panes}
        focusedPaneId={workspace.focusedPaneId}
        tabItems={tabItems}
        newTabShortcut={shortcutFor("newTab", usesMacKeys) ?? ""}
        toolbar={
            <Toolbar
              titlebarInset={hasOverlayTitlebar && !fullscreen}
              hasDocument={hasDocument}
              markdownMode={markdownSnapshot?.mode ?? null}
              sidebarOpen={sidebarOpen}
              findOpen={findOpen}
              darkPages={darkPages}
              darkPagesImages={darkPagesImages}
              onDarkPagesImages={setDarkPagesImages}
              pageNumber={activeSnapshot?.pageNumber ?? 1}
              pagesCount={activeSnapshot?.pagesCount ?? 0}
              pageLabels={activeSnapshot?.pageLabels ?? null}
              scale={activeSnapshot?.scale ?? 1}
              scaleValue={activeSnapshot?.scaleValue ?? "page-width"}
              tools={tools}
              onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
              onOpen={() => openSource(pickDocument())}
              onSave={() => save(false)}
              onPrint={canPrint ? () => runCommandRef.current("print") : undefined}
              onSlideshow={canPresent ? () => runCommandRef.current("startSlideshow") : undefined}
              onPage={(page) => viewer?.goToPage(page, true)}
              onZoom={(direction) => viewer?.zoom(direction)}
              onZoomValue={(value) => viewer?.setZoom(value)}
              onRotate={() => runCommandRef.current("rotatePagesRight")}
              onToggleFind={toggleFind}
              onToggleDarkPages={() => setDarkPagesPreference(darkPages ? "off" : "on")}
              theme={theme.choice}
              onTheme={theme.choose}
              onPreviewTheme={theme.preview}
              onTouchCommand={isMobile ? (id) => runCommandRef.current(id) : undefined}
              onToggleSource={() => activeMarkdown()?.toggleSource()}
            />
        }
        onMenu={openAppMenu}
        overlay={dropHover === "open" && <div className="drop-overlay">Drop to open</div>}
        onSelectTab={selectTab}
        onCloseTab={closeTab}
        onTabMenu={openTabMenu}
        onNewTab={(paneId) => newTab(paneId)}
        onFocusPane={(paneId) => update((current) => ws.focusPane(current, paneId))}
        onMoveTab={moveTab}
        onResize={(sizes) => update((current) => ws.resizePanes(current, sizes))}
        onTearOff={tearOffTab}
      >
        <TabContents
          workspace={workspace}
          welcome={{
            shortcut: shortcutFor("open", usesMacKeys) ?? "",
            recent: recentFiles,
            onOpen: () => openSource(pickDocument()),
            onOpenRecent: openRecent,
            onRemoveRecent: (entry) => removeRecentFile(entry.path),
            onClearRecent: () => clearRecentFiles(),
            onAbout: () => openAbout("about"),
            sources: plugins.sources.list,
            onOpenFrom: (id) => void plugins.run(id),
          }}
          documentProps={{
            sidebarOpen,
            sidebarTab,
            onSidebarTab: setSidebarTab,
            documentMap,
            darkPages,
            keepImages: darkPagesImages === "keep",
            defaultModes: viewControls.defaultModes,
            editorDefaults: editorOptions.remembered,
            onDocumentSidebar: showSidebar,
            requestPassword: passwordFor,
            onSnapshot: handleSnapshot,
            onLoaded: (id, source, protection) => {
              handleLoaded(id);
              pageEdits.documentLoaded(id, source, protection);
            },
            onOwnerPassword: pageEdits.ownerPasswordUsed,
            onFailed: (id, error, source) => !pageEdits.documentFailed(id, source) && handleFailed(id, error),
            onOpenUrl: openExternal,
            onPageAction: (id, action) => pageEdits.pageAction(id, action, (command) => runCommandRef.current(command)),
            onMenuCommand: (id, pages) => runCommandRef.current(id, { pages }),
            onUndoRemoval: pageEdits.undoIn,
            onOpenSource: (source) => openSource(source),
            edits: pageEdits,
            toolChest: (viewer) => <ToolChestList chest={markupControls.chest.panel} viewer={viewer} />,
          }}
          markdownProps={{ sidebarOpen, documentMap, onSnapshot: handleMarkdownSnapshot, onLoaded: handleLoaded, onOpenUrl: openExternal, onOpenFile: markdown.openLinked }}
          caretBrowsing={viewControls.caretBrowsing}
          compareFor={comparison.viewFor}
          markdownCompareFor={comparison.markdownViewFor}
          setHandle={setHandle}
          setMarkdownHandle={setMarkdownHandle}
        />
      </PaneGrid>
      <PasswordDialog request={passwords.current} onSubmit={passwords.resolvePassword} />
      <UpdateDialog
        offer={updatePrompt.offer}
        updateInstall={updateInstall}
        onLater={updatePrompt.later}
        onSkip={updatePrompt.skip}
        onDownload={updatePrompt.download}
        onRestart={() => quitApp(true)}
      />
      <ExportImagesDialog {...imageExport.dialog} />
      <CompressDialog {...compress.dialog} />
      <OverlayDialog {...overlay.dialog} />
      <OcrDialog {...ocr.dialog} />
      <PosterDialog {...printing.posterDialog} />
      <PrintProgressDialog {...printing.progressDialog} />
      <SlideshowStart {...slideshow.start} />
      {slideshow.presenter && <PresenterView {...slideshow.presenter} />}
      <SignDigitallyDialog {...signing.dialog} />
      <AboutDialog
        request={infoSheet?.kind === "about" ? infoSheet : null}
        updateInstall={updateInstall}
        onRestart={() => quitApp(true)}
        onClose={() => setInfoSheet(null)}
      />
      <ShortcutsDialog open={infoSheet?.kind === "shortcuts"} isMac={usesMacKeys} onClose={() => setInfoSheet(null)} />
      <StampPicker {...markupControls.picker} />
      <ToolSheet {...markupControls.chest.sheet} />
      <PluginSheets plugins={plugins} />
      <QuickPick mode={quickPick.mode} onPick={quickPick.pick} onClose={quickPick.close} onHighlight={quickPick.highlight} />
    </div>
  );
}
