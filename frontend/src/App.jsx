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
  const [backendStatus, setBackendStatus] = useState("online");
  const [sharedPrefix, setSharedPrefix] = useState("app");

  const refreshStats = useCallback(async () => {
    try {
      const data = await api.getStats();
      setStats(data);
      setBackendStatus("online");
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
              Unable to reach the Flask backend API. Ensure the backend server is running
              {import.meta.env.VITE_API_BASE_URL ? (
                <>
                  {" "}
                  at <code className="mono">{import.meta.env.VITE_API_BASE_URL}</code>
                </>
              ) : (
                <>
                  {" "}
                  on <code className="mono">http://127.0.0.1:5000</code>
                </>
              )}
              .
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
        IntelliSearch • Custom Python Trie + Top-K Caching • React + Vite + Flask
      </footer>
    </div>
  );
}
