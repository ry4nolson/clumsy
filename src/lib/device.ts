export type Device = "android" | "mac" | "windows" | "other";

export function deviceFrom(userAgent: string): Device {
  if (userAgent.includes("Android")) {
    return "android";
  }
  if (userAgent.includes("Mac")) {
    return "mac";
  }
  return userAgent.includes("Windows") ? "windows" : "other";
}

export const deviceLabels: Record<Device, string> = {
  android: "Android",
  mac: "macOS Universal",
  windows: "Windows x64",
  other: "Linux",
};
