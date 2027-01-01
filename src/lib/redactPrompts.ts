import { ask } from "@tauri-apps/plugin-dialog";
import { isDesktop } from "./platform";

export const pictureQuestion = (pages: Array<{ page: number; reason: string }>, nameOf: (page: number) => string) => {
  const names = [...new Set(pages.map(({ page }) => page))].map(nameOf);
  const [subject, them] = names.length === 1 ? [`Page ${names[0]}`, "it"] : [`Pages ${names.join(", ")}`, "each one"];
  const reason = pages[0].reason ? `\n\nReason: ${pages[0].reason}.` : "";
  return `${subject} can't be redacted piece by piece. Clumsy can turn ${them} into a picture with the covered parts gone instead. It looks the same, but its text, links and form fields won't work anymore.${reason}`;
};

export async function askForPicture(pages: Array<{ page: number; reason: string }>, nameOf: (page: number) => string) {
  const prompt = pictureQuestion(pages, nameOf);
  return isDesktop ? ask(prompt, { title: "Turn this page into a picture?", kind: "warning", okLabel: "Use a Picture", cancelLabel: "Cancel" }) : window.confirm(prompt);
}

export async function confirmSaveUnredacted(count: number) {
  const prompt = `${count === 1 ? "A redaction box hasn't" : `${count} redaction boxes haven't`} been applied, so what's under ${count === 1 ? "it" : "them"} is still in the file. Save anyway?`;
  return isDesktop ? ask(prompt, { title: "Save without redacting?", kind: "warning", okLabel: "Save Without Redacting", cancelLabel: "Cancel" }) : window.confirm(prompt);
}
