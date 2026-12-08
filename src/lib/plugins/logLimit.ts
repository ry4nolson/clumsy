import type { LogLevel } from "./sandbox";

export const MAX_LOG_TEXT = 4000;
export const LOGS_PER_SECOND = 50;

export function createLogLimiter(send: (level: LogLevel, text: string) => void, now: () => number = Date.now) {
  let windowStart = 0;
  let sent = 0;
  let dropped = 0;
  return (level: LogLevel, text: string) => {
    if (now() - windowStart >= 1000) {
      windowStart = now();
      sent = 0;
      if (dropped) {
        send("warn", `${dropped} log lines were dropped because the plugin logged too fast.`);
        dropped = 0;
      }
    }
    if (sent >= LOGS_PER_SECOND) {
      dropped += 1;
      return;
    }
    sent += 1;
    send(level, text.slice(0, MAX_LOG_TEXT));
  };
}
