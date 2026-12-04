import React, { useCallback, useEffect, useState } from "react";
import Navbar from "./components/Navbar";
import HomePage from "./pages/HomePage";
import VisualizerPage from "./pages/VisualizerPage";
import BenchmarkPage from "./pages/BenchmarkPage";
import DatasetPage from "./pages/DatasetPage";
import AboutPage from "./pages/AboutPage";
import { api } from "./services/api";

export default function App() {
  const [activePage, setActivePage] = useState("home");
  const [stats, setStats] = useState(null);
  const [backendStatus, setBackendStatus] = useState("connecting");
  const [sharedPrefix, setSharedPrefix] = useState("app");

  const refreshStats = useCallback(async () => {
    try {
      const data = await api.getStats();
      setStats(data);
      setBackendStatus(data?.runtime_mode === "browser" ? "browser" : "online");
    } catch {
      setBackendStatus("offline");
    }
  }, []);

  useEffect(() => {
    refreshStats();
  }, [refreshStats]);

  return (
    <div className="app-shell">
      <Navbar
        activePage={activePage}
        onNavigate={setActivePage}
        backendStatus={backendStatus}
        totalWords={stats?.total_words}
      />

      <main className="main-content">
        {backendStatus === "offline" && (
          <div className="alert alert-error" style={{ marginBottom: "20px" }}>
            <span>
              Unable to initialize the IntelliSearch search engine or load the bundled vocabulary dataset.
            </span>
          </div>
        )}

        {activePage === "home" && (
          <HomePage
            stats={stats}
            onRefreshStats={refreshStats}
            onNavigate={setActivePage}
            onPrefillQuery={setSharedPrefix}
          />
        )}
        {activePage === "visualizer" && <VisualizerPage initialQuery={sharedPrefix} />}
        {activePage === "benchmark" && <BenchmarkPage stats={stats} initialQuery={sharedPrefix} />}
        {activePage === "dataset" && <DatasetPage stats={stats} onRefreshStats={refreshStats} />}
        {activePage === "about" && <AboutPage />}
      </main>

      <footer className="footer">
        {backendStatus === "browser"
          ? "IntelliSearch • Trie + Per-Node Top-K Caching • React + Vite (In-Browser Engine)"
          : "IntelliSearch • Custom Python Trie + Top-K Caching • React + Vite + Flask"}
      </footer>
    </div>
  );
}
