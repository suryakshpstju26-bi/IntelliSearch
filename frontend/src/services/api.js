import { localEngine } from "./localEngine.js";

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

let resolvedMode = null;
let modeProbePromise = null;

function isStaticGithubPagesOrigin() {
  if (typeof window === "undefined") return false;
  return window.location.hostname.endsWith(".github.io") && !API_BASE;
}

async function detectRuntimeMode() {
  if (resolvedMode) return resolvedMode;
  if (modeProbePromise) return modeProbePromise;

  modeProbePromise = (async () => {
    if (isStaticGithubPagesOrigin()) {
      resolvedMode = "browser";
      return resolvedMode;
    }

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutMs = API_BASE ? 2500 : 1200;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const response = await fetch(`${API_BASE}/api/health`, {
        signal: controller?.signal,
      });
      const contentType = response.headers.get("content-type") || "";
      if (response.ok && contentType.includes("application/json")) {
        const data = await response.json();
        if (data?.status === "ok" && data?.service === "IntelliSearch API") {
          resolvedMode = "flask";
          return resolvedMode;
        }
      }
    } catch {
      // Backend unreachable; seamlessly use the in-browser Trie engine.
    } finally {
      if (timer) clearTimeout(timer);
    }

    resolvedMode = "browser";
    return resolvedMode;
  })();

  return modeProbePromise;
}

async function requestRemote(path, options = {}) {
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

async function withMode(remoteFn, localFn) {
  const mode = await detectRuntimeMode();
  if (mode === "flask") {
    return remoteFn();
  }
  return localFn();
}

export const api = {
  getRuntimeMode: () => detectRuntimeMode(),

  getHealth: () =>
    withMode(
      async () => ({ ...(await requestRemote("/api/health")), runtime_mode: "flask" }),
      () => localEngine.getHealth()
    ),

  getStats: () =>
    withMode(
      async () => ({ ...(await requestRemote("/api/stats")), runtime_mode: "flask" }),
      () => localEngine.getStats()
    ),

  search: (query, limit = 10, algo = "trie") => {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
      algo,
    });
    return withMode(
      () => requestRemote(`/api/search?${params.toString()}`),
      () => localEngine.search(query, limit, algo)
    );
  },

  searchAll: (query) => {
    const params = new URLSearchParams({ q: query });
    return withMode(
      () => requestRemote(`/api/search/all?${params.toString()}`),
      () => localEngine.searchAll(query)
    );
  },

  benchmark: (query, size, iterations = 15) => {
    const params = new URLSearchParams({
      q: query,
      iterations: String(iterations),
    });
    if (size) {
      params.set("size", String(size));
    }
    return withMode(
      () => requestRemote(`/api/benchmark?${params.toString()}`),
      () => localEngine.benchmark(query, size, iterations)
    );
  },

  visualizeTrie: (query) => {
    const params = new URLSearchParams({ q: query });
    return withMode(
      () => requestRemote(`/api/trie/visualize?${params.toString()}`),
      () => localEngine.visualizeTrie(query)
    );
  },

  getDatasetSample: (limit = 25, offset = 0, query = "") => {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
      q: query,
    });
    return withMode(
      () => requestRemote(`/api/dataset/sample?${params.toString()}`),
      () => localEngine.getDatasetSample(limit, offset, query)
    );
  },

  uploadDatasetFile: (file) =>
    withMode(
      () => {
        const formData = new FormData();
        formData.append("file", file);
        return requestRemote("/api/dataset/upload", {
          method: "POST",
          body: formData,
        });
      },
      () => localEngine.uploadDatasetFile(file)
    ),

  rebuildDataset: (resetDefault = false) =>
    withMode(
      () =>
        requestRemote("/api/dataset/rebuild", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reset_default: resetDefault }),
        }),
      () => localEngine.rebuildDataset(resetDefault)
    ),
};
