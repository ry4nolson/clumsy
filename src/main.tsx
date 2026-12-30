import ReactDOM from "react-dom/client";
import App from "./App";
import { SlideshowAudience } from "./components/SlideshowAudience";
import { installTouchShell } from "./lib/backButton";
import { isMac, isMobile, showContextMenu, showDocumentMenu } from "./lib/platform";
import { blockWebviewMenu } from "./lib/shellMenu";
import { isShowWindow, parseShowStart } from "./lib/slideshowSync";
import "./styles.css";
import "./touch.css";
import "./touchMarkup.css";

if (!isMobile) {
  blockWebviewMenu((copy, point) =>
    void (isMac ? showDocumentMenu({ palette: null, sections: [{ items: [{ kind: "copy", label: "Copy" }] }] }, point, () => undefined) : showContextMenu([{ label: "Copy", run: copy }])),
  );
}

if (isMobile) {
  document.documentElement.classList.add("touch");
  installTouchShell();
}

const showWindow = isShowWindow(window.location.search);
const show = parseShowStart(window.location.search);

if (showWindow) {
  document.documentElement.classList.add("show-window");
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(showWindow ? show && <SlideshowAudience start={show} /> : <App />);
