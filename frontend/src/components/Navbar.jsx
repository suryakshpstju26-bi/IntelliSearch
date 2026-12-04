import React from "react";
import {
  BookOpen,
  Cpu,
  Database,
  Gauge,
  GitBranch,
  Search,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "home", label: "Search", icon: Search },
  { id: "visualizer", label: "Trie Visualizer", icon: GitBranch },
  { id: "benchmark", label: "Benchmarks", icon: Gauge },
  { id: "dataset", label: "Dataset", icon: Database },
  { id: "about", label: "Architecture", icon: BookOpen },
];

export default function Navbar({ activePage, onNavigate, backendStatus, totalWords }) {
  return (
    <header className="navbar">
      <div className="navbar-inner">
        <button
          type="button"
          className="brand"
          onClick={() => onNavigate("home")}
          aria-label="IntelliSearch Home"
        >
          <span className="brand-mark">
            <Cpu size={16} />
          </span>
          <span>
            <span className="brand-name">IntelliSearch</span>
            <span className="brand-sub">Prefix Search Engine</span>
          </span>
        </button>

        <nav className="nav-links" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-btn ${isActive ? "active" : ""}`}
                onClick={() => onNavigate(item.id)}
              >
                <Icon size={15} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div
          className={`status-pill mono ${backendStatus === "offline" ? "offline" : ""}`}
          title={
            backendStatus === "browser"
              ? "Running in In-Browser Trie Engine (Static Mode)"
              : backendStatus === "offline"
              ? "Search Engine Offline"
              : "Connected to Flask Backend API"
          }
        >
          <span className="status-dot" />
          <span>
            {backendStatus === "offline"
              ? "Engine Offline"
              : backendStatus === "connecting"
              ? "Loading index..."
              : backendStatus === "browser"
              ? `${Number(totalWords || 0).toLocaleString()} indexed · Browser`
              : `${Number(totalWords || 0).toLocaleString()} indexed`}
          </span>
        </div>
      </div>
    </header>
  );
}
