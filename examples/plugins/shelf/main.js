const base = "http://localhost:8787";

const address = (path, values) => {
  const query = Object.entries(values)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join("&");
  return `${base}${path}${query ? `?${query}` : ""}`;
};

const failed = (response) => new Error(`The shelf server answered ${response.status}. Is scripts/shelf-server.mjs running?`);

clumsy.sources.register("shelf", {
  async list({ folder, query, cursor }) {
    const response = await clumsy.http.request({ url: address("/list", { folder, query, cursor }) });
    if (response.status !== 200) {
      throw failed(response);
    }
    return response.json();
  },

  async open({ ref }) {
    const response = await clumsy.http.request({ url: address("/file", { ref }), download: true });
    if (response.status !== 200) {
      throw failed(response);
    }
    return { name: ref.split("/").pop(), content: response.content, version: response.headers["x-version"], canSave: true };
  },

  async save({ ref, version, content }) {
    const response = await clumsy.http.request({ url: address("/file", { ref }), method: "PUT", headers: { "x-version": version ?? "" }, body: content });
    if (response.status === 409) {
      return { conflict: true };
    }
    if (response.status !== 200) {
      throw failed(response);
    }
    return { version: response.headers["x-version"] };
  },
});

clumsy.links.register(async ({ path, query }) => {
  if (path === "open" && query.ref) {
    await clumsy.sources.open("shelf", query.ref);
  }
});
