import { ask } from "@tauri-apps/plugin-dialog";
import { scanSignaturesOffThread, signaturesRemovedBy } from "./pageEditWorker";
import type { Version } from "./pageHistory";
import { isDesktop } from "./platform";
import { intactSignatures, mayHaveSignatures, signatureWarning } from "./signatureBytes";

export async function signaturesAtRisk(version: Version) {
  const tagged = signaturesRemovedBy(version.bytes);
  if (tagged || !mayHaveSignatures(version.bytes)) {
    return tagged;
  }
  const scan = await scanSignaturesOffThread(version.bytes.slice(), version.protection?.password).catch(() => null);
  return intactSignatures(scan);
}

export async function confirmSignatureRemoval(count: number, action: string) {
  const prompt = signatureWarning(count, action);
  if (!prompt) {
    return true;
  }
  if (!isDesktop) {
    return window.confirm(prompt);
  }
  return ask(prompt, { title: count === 1 ? "Remove the digital signature?" : "Remove the digital signatures?", kind: "warning", okLabel: "Continue", cancelLabel: "Cancel" });
}
