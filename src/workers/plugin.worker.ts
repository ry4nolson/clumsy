import type { PluginWorkerRequest } from "../lib/plugins/workerMain";

const main = import("../lib/plugins/workerMain");

self.onmessage = ({ data }: MessageEvent<PluginWorkerRequest>) => void main.then(({ receive }) => receive(data));
