import { shortcutFor, type CommandId } from "./commands";
import { usesMacKeys } from "./platform";

export function withShortcut(label: string, id: CommandId, isMac = usesMacKeys) {
  const shortcut = shortcutFor(id, isMac);
  return shortcut ? `${label} (${shortcut})` : label;
}
