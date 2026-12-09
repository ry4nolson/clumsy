import type { FileTab } from "../tabs";

export type RemoteSaveResult = "saved" | "copy" | "cancelled";

export type RemoteSaver = {
  canSave: (tab: FileTab) => boolean;
  save: (tab: FileTab, bytes: Uint8Array) => Promise<RemoteSaveResult>;
};

let saver: RemoteSaver | null = null;

export const setRemoteSaver = (next: RemoteSaver | null) => {
  saver = next;
};

export const remoteSaver = () => saver;
