const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, options);
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : { error: await response.text() };

  if (!response.ok) {
    throw new Error(data?.error || `Request failed (${response.status})`);
  }
  return data;
}

export const api = {
  getHealth: () => request("/api/health"),
  getStats: () => request("/api/stats"),
  search: (query, limit = 10, algo = "trie") => {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
      algo,
    });
    return request(`/api/search?${params.toString()}`);
  },
  searchAll: (query) => {
    const params = new URLSearchParams({ q: query });
    return request(`/api/search/all?${params.toString()}`);
  },
  benchmark: (query, size, iterations = 15) => {
    const params = new URLSearchParams({
      q: query,
      iterations: String(iterations),
    });
    if (size) {
      params.set("size", String(size));
    }
    return request(`/api/benchmark?${params.toString()}`);
  },
  visualizeTrie: (query) => {
    const params = new URLSearchParams({ q: query });
    return request(`/api/trie/visualize?${params.toString()}`);
  },
  getDatasetSample: (limit = 25, offset = 0, query = "") => {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
      q: query,
    });
    return request(`/api/dataset/sample?${params.toString()}`);
  },
  uploadDatasetFile: (file) => {
    const formData = new FormData();
    formData.append("file", file);
    return request("/api/dataset/upload", {
      method: "POST",
      body: formData,
    });
  },
  rebuildDataset: (resetDefault = false) =>
    request("/api/dataset/rebuild", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reset_default: resetDefault }),
    }),
};
