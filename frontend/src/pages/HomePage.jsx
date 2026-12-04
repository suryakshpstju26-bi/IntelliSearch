import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Gauge,
  GitBranch,
  Search,
  X,
} from "lucide-react";
import { api } from "../services/api";

function HighlightedWord({ word, prefix }) {
  if (!prefix) return <span>{word}</span>;
  const normWord = word.toLowerCase();
  const normPrefix = prefix.toLowerCase();
  if (!normWord.startsWith(normPrefix)) {
    return <span>{word}</span>;
  }
  const matched = word.slice(0, normPrefix.length);
  const rest = word.slice(normPrefix.length);
  return (
    <span>
      <mark className="prefix-highlight">{matched}</mark>
      <span>{rest}</span>
    </span>
  );
}

const ALGO_LABELS = {
  trie: "Trie (Top-K Cached)",
  trie_all: "Trie (All Matches)",
  binary: "Binary Search",
  linear: "Linear Search",
};

const QUICK_PREFIXES = ["app", "search", "alg", "data", "int", "pro", "auto"];

export default function HomePage({ stats, onRefreshStats, onNavigate, onPrefillQuery }) {
  const [query, setQuery] = useState("");
  const [algo, setAlgo] = useState("trie");
  const [limit, setLimit] = useState(10);
  const [showAllMode, setShowAllMode] = useState(false);
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedWord, setSelectedWord] = useState(null);

  const containerRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setError("");
      setActiveIndex(-1);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = showAllMode
          ? await api.searchAll(trimmed)
          : await api.search(trimmed, limit, algo);
        if (!cancelled) {
          setResults(data);
          setError("");
          setActiveIndex(-1);
          setIsOpen(true);
          onRefreshStats();
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "Search failed");
          setResults(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, algo, limit, showAllMode]);

  const suggestions = results?.suggestions || [];

  const handleSelectSuggestion = (item) => {
    setSelectedWord(item);
    setQuery(item.word);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleClear = () => {
    setQuery("");
    setResults(null);
    setSelectedWord(null);
    setError("");
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (!isOpen || suggestions.length === 0) {
      if (e.key === "Escape") setIsOpen(false);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = activeIndex >= 0 ? suggestions[activeIndex] : suggestions[0];
      if (chosen) handleSelectSuggestion(chosen);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  const activeAlgoDisplay = showAllMode
    ? ALGO_LABELS.trie_all
    : ALGO_LABELS[results?.algorithm || stats?.current_algorithm || algo] || "Trie (Top-K Cached)";

  return (
    <div className="animate-in">
      {/* Search Hero */}
      <section className="hero-section">
        <h1 className="hero-title">IntelliSearch</h1>
        <p className="hero-tagline">Smarter Search. Faster Suggestions.</p>
        <p className="hero-desc">
          Real-time prefix autocomplete across{" "}
          <span className="mono" style={{ color: "var(--text-primary)", fontWeight: 600 }}>
            {Number(stats?.total_words || 0).toLocaleString()}
          </span>{" "}
          unique words powered by a memory-optimized Trie with per-node Top-K caching.
        </p>

        {/* Precision Search Toolbar */}
        <div className="search-toolbar">
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.76rem", color: "var(--text-muted)", fontWeight: 600 }}>
              ALGORITHM
            </span>
            <div className="segmented" role="group" aria-label="Search algorithm">
              {[
                { id: "trie", label: "Trie Top-K" },
                { id: "binary", label: "Binary" },
                { id: "linear", label: "Linear" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={showAllMode}
                  className={`segmented-btn ${!showAllMode && algo === opt.id ? "active" : ""}`}
                  onClick={() => setAlgo(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.76rem", color: "var(--text-muted)", fontWeight: 600 }}>
              LIMIT
            </span>
            <div className="segmented" role="group" aria-label="Suggestion limit">
              {[5, 10, 20, 50].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={showAllMode}
                  className={`segmented-btn mono ${!showAllMode && limit === n ? "active" : ""}`}
                  onClick={() => setLimit(n)}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                className={`segmented-btn ${showAllMode ? "active" : ""}`}
                onClick={() => setShowAllMode((v) => !v)}
              >
                All
              </button>
            </div>
          </div>
        </div>

        {/* Search Box & Autocomplete Dropdown */}
        <div className="search-container" ref={containerRef}>
          <div className="search-box">
            <Search size={18} style={{ color: "var(--accent-sky)", flexShrink: 0 }} />
            <input
              ref={inputRef}
              type="text"
              className="search-input"
              value={query}
              placeholder="Type a prefix to search (e.g. app, search, alg, auto)..."
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedWord(null);
                setIsOpen(true);
              }}
              onFocus={() => {
                if (query.trim() && results) setIsOpen(true);
              }}
              onKeyDown={handleKeyDown}
              aria-label="Autocomplete search input"
              autoComplete="off"
            />
            {loading && (
              <span className="badge badge-cyan mono" style={{ fontSize: "0.72rem" }}>
                Querying
              </span>
            )}
            {query && (
              <button
                type="button"
                className="btn-ghost"
                onClick={handleClear}
                aria-label="Clear search"
                style={{
                  borderRadius: "6px",
                  padding: "6px",
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              flexWrap: "wrap",
              marginTop: "10px",
              justifyContent: "center",
            }}
          >
            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Samples:</span>
            {QUICK_PREFIXES.map((p) => (
              <button
                key={p}
                type="button"
                className="btn btn-secondary mono"
                style={{ padding: "3px 9px", fontSize: "0.76rem" }}
                onClick={() => {
                  setQuery(p);
                  setSelectedWord(null);
                  setIsOpen(true);
                  inputRef.current?.focus();
                }}
              >
                {p}
              </button>
            ))}
          </div>

          {error && (
            <div className="alert alert-error" style={{ marginTop: "12px" }}>
              <span>{error}</span>
            </div>
          )}

          {isOpen && query.trim() && results && !error && (
            <div className="search-dropdown" role="listbox" aria-label="Autocomplete suggestions">
              <div className="dropdown-meta">
                <span>
                  <strong className="mono" style={{ color: "var(--text-primary)" }}>
                    {results.total_matches.toLocaleString()}
                  </strong>{" "}
                  matching {results.total_matches === 1 ? "word" : "words"}
                  {results.total_matches > suggestions.length
                    ? ` · top ${suggestions.length}`
                    : ""}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span className="badge badge-cyan mono">{results.response_time_ms} ms</span>
                  <span className="badge badge-emerald mono">
                    {results.work_saved_pct}% work saved
                  </span>
                  <span className="mono" style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                    Examined: {results.words_examined.toLocaleString()}
                  </span>
                </div>
              </div>

              {suggestions.length === 0 ? (
                <div style={{ padding: "26px 16px", textAlign: "center", color: "var(--text-secondary)" }}>
                  <p style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                    No matching words found for "{results.query}"
                  </p>
                  <p style={{ fontSize: "0.82rem", marginTop: "4px", color: "var(--text-muted)" }}>
                    Try another prefix or upload a custom vocabulary dataset.
                  </p>
                </div>
              ) : (
                <ul className="suggestion-list">
                  {suggestions.map((item, idx) => (
                    <li
                      key={item.word}
                      role="option"
                      aria-selected={idx === activeIndex}
                      className={`suggestion-item ${idx === activeIndex ? "active" : ""}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelectSuggestion(item)}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                        <span
                          className="mono"
                          style={{
                            width: "28px",
                            fontSize: "0.74rem",
                            color: "var(--text-muted)",
                            flexShrink: 0,
                          }}
                        >
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span style={{ fontSize: "0.95rem", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis" }}>
                          <HighlightedWord word={item.word} prefix={results.query} />
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                        {item.score_type === "synthetic" ? (
                          <span className="badge badge-neutral" title="Synthetic dictionary score">
                            Synthetic
                          </span>
                        ) : (
                          <span className="badge badge-emerald" title="Real corpus frequency score">
                            Corpus
                          </span>
                        )}
                        <span className="badge badge-cyan mono">
                          {Number(item.popularity).toLocaleString()}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {selectedWord && (
          <div
            className="alert alert-success"
            style={{
              maxWidth: "820px",
              margin: "14px auto 0",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <CheckCircle2 size={16} />
              <span>
                Selected <strong className="mono">"{selectedWord.word}"</strong> · Score{" "}
                <strong className="mono">{Number(selectedWord.popularity).toLocaleString()}</strong>
              </span>
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                onClick={() => {
                  onPrefillQuery(selectedWord.word.slice(0, 4) || selectedWord.word);
                  onNavigate("visualizer");
                }}
              >
                Inspect in Trie
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                onClick={() => {
                  onPrefillQuery(selectedWord.word.slice(0, 4) || selectedWord.word);
                  onNavigate("benchmark");
                }}
              >
                Benchmark Prefix
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Telemetry Strip */}
      <section className="grid-4" style={{ marginBottom: "28px" }}>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Indexed Words</span>
            <Database size={14} style={{ color: "var(--accent-sky)" }} />
          </div>
          <div className="kpi-value mono">
            {Number(stats?.total_words || 0).toLocaleString()}
          </div>
          <div className="kpi-note tabular">
            {Number(stats?.corpus_scored_words || 0).toLocaleString()} corpus-scored ·{" "}
            {stats?.source_name || "default_dataset.tsv"}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Searches Performed</span>
            <Activity size={14} style={{ color: "var(--accent-cyan)" }} />
          </div>
          <div className="kpi-value mono">
            {Number(stats?.searches_performed || 0).toLocaleString()}
          </div>
          <div className="kpi-note">Live session API queries</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Avg Response Time</span>
            <Clock size={14} style={{ color: "var(--accent-emerald)" }} />
          </div>
          <div className="kpi-value mono">
            {stats?.average_response_time_ms !== undefined
              ? `${stats.average_response_time_ms} ms`
              : "0 ms"}
          </div>
          <div className="kpi-note mono">
            {results
              ? `Latest: ${results.response_time_ms} ms`
              : stats?.runtime_mode === "browser"
              ? "Measured via performance.now()"
              : "Measured via time.perf_counter()"}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Active Algorithm</span>
            <Cpu size={14} style={{ color: "var(--accent-amber)" }} />
          </div>
          <div className="kpi-value" style={{ fontSize: "1.12rem", marginTop: "10px" }}>
            {activeAlgoDisplay}
          </div>
          <div className="kpi-note mono">
            {Number(stats?.trie_node_count || 0).toLocaleString()} Trie nodes
          </div>
        </div>
      </section>

      {/* Platform Modules */}
      <section>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h2 style={{ fontSize: "0.82rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)" }}>
            Platform Modules
          </h2>
        </div>
        <div className="grid-4">
          <div className="card card-interactive" onClick={() => onNavigate("visualizer")}>
            <GitBranch size={18} style={{ color: "var(--accent-sky)", marginBottom: "10px" }} />
            <h3 style={{ fontSize: "0.96rem", fontWeight: 600 }}>Trie Visualizer</h3>
            <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "5px" }}>
              Trace prefix traversal paths, shared prefix compression, and Top-K cache lookups.
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "5px", marginTop: "12px", color: "var(--accent-sky)", fontSize: "0.8rem", fontWeight: 600 }}>
              <span>Open Visualizer</span>
              <ArrowRight size={14} />
            </div>
          </div>

          <div className="card card-interactive" onClick={() => onNavigate("benchmark")}>
            <Gauge size={18} style={{ color: "var(--accent-cyan)", marginBottom: "10px" }} />
            <h3 style={{ fontSize: "0.96rem", fontWeight: 600 }}>Performance Benchmarks</h3>
            <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "5px" }}>
              Compare Linear, Binary, and Trie search across 10K to 1M+ dataset scales.
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "5px", marginTop: "12px", color: "var(--accent-sky)", fontSize: "0.8rem", fontWeight: 600 }}>
              <span>Run Benchmarks</span>
              <ArrowRight size={14} />
            </div>
          </div>

          <div className="card card-interactive" onClick={() => onNavigate("dataset")}>
            <Database size={18} style={{ color: "var(--accent-emerald)", marginBottom: "10px" }} />
            <h3 style={{ fontSize: "0.96rem", fontWeight: 600 }}>Dataset Management</h3>
            <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "5px" }}>
              Upload CSV/TSV/JSON corpora, inspect corpus vs synthetic scores, and rebuild indexes.
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "5px", marginTop: "12px", color: "var(--accent-sky)", fontSize: "0.8rem", fontWeight: 600 }}>
              <span>Manage Dataset</span>
              <ArrowRight size={14} />
            </div>
          </div>

          <div className="card card-interactive" onClick={() => onNavigate("about")}>
            <BookOpen size={18} style={{ color: "var(--accent-amber)", marginBottom: "10px" }} />
            <h3 style={{ fontSize: "0.96rem", fontWeight: 600 }}>DSA Architecture</h3>
            <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "5px" }}>
              Review memory-optimized Trie storage, Top-K caching, and Big-O complexity bounds.
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "5px", marginTop: "12px", color: "var(--accent-sky)", fontSize: "0.8rem", fontWeight: 600 }}>
              <span>Read Architecture</span>
              <ArrowRight size={14} />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
