import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Database,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
} from "lucide-react";
import { api } from "../services/api";

const SAMPLE_CSV = `word,popularity,frequency
apple,95000,1240
application,80000,980
apply,65000,810
app,92000,1180
approach,58000,640
banana,90000,1100
search,98000,1450
algorithm,94000,1320
trie,88000,1080
intellisearch,99500,1500
`;

const SAMPLE_JSON = JSON.stringify(
  [
    { word: "apple", popularity: 95000, frequency: 1240 },
    { word: "application", popularity: 80000, frequency: 980 },
    { word: "apply", popularity: 65000, frequency: 810 },
    { word: "banana", popularity: 90000, frequency: 1100 },
    { word: "intellisearch", popularity: 99500, frequency: 1500 },
  ],
  null,
  2
);

function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function DatasetPage({ stats, onRefreshStats }) {
  const [sampleData, setSampleData] = useState({ entries: [], total: 0 });
  const [filterQ, setFilterQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef(null);
  const limit = 15;

  const loadSample = async (nextOffset = offset, nextQ = filterQ) => {
    try {
      const data = await api.getDatasetSample(limit, nextOffset, nextQ);
      setSampleData(data);
    } catch (err) {
      setErrorMsg(err.message || "Failed to fetch sample entries");
    }
  };

  useEffect(() => {
    loadSample(0, filterQ);
  }, []);

  const handleFile = async (file) => {
    if (!file) return;
    setUploading(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await api.uploadDatasetFile(file);
      setStatusMsg(res.message);
      await onRefreshStats();
      setOffset(0);
      await loadSample(0, "");
      setFilterQ("");
    } catch (err) {
      setErrorMsg(err.message || "Upload validation failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRebuild = async (resetDefault = false) => {
    setRebuilding(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await api.rebuildDataset(resetDefault);
      setStatusMsg(res.message);
      await onRefreshStats();
      setOffset(0);
      await loadSample(0, filterQ);
    } catch (err) {
      setErrorMsg(err.message || "Rebuild failed");
    } finally {
      setRebuilding(false);
    }
  };

  return (
    <div className="animate-in">
      <div className="section-header">
        <div>
          <div className="page-eyebrow">Corpus & Index Lifecycle</div>
          <h1 className="page-title">Dataset Management</h1>
          <p className="page-subtitle">
            Manage large-scale English corpora (500K–1M+ words), upload CSV/TSV/JSON files, and rebuild the Trie index.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={rebuilding}
            onClick={() => handleRebuild(false)}
          >
            <RefreshCw size={14} />
            <span>{rebuilding ? "Rebuilding..." : "Rebuild Trie"}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={rebuilding}
            onClick={() => handleRebuild(true)}
          >
            <RotateCcw size={14} />
            <span>Restore Default Corpus</span>
          </button>
        </div>
      </div>

      {/* Dataset Stats */}
      <div className="grid-4" style={{ marginBottom: "18px" }}>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Unique Words Indexed</span>
            <Database size={14} style={{ color: "var(--accent-sky)" }} />
          </div>
          <div className="kpi-value mono">{Number(stats?.total_words || 0).toLocaleString()}</div>
          <div className="kpi-note">{stats?.source_name || "default_dataset.tsv"}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Score Breakdown</span>
          </div>
          <div className="kpi-value mono" style={{ fontSize: "1.25rem", marginTop: "10px" }}>
            {Number(stats?.corpus_scored_words || 0).toLocaleString()}
          </div>
          <div className="kpi-note tabular">
            Corpus-scored · {Number(stats?.synthetic_scored_words || 0).toLocaleString()} synthetic
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Trie Nodes</span>
          </div>
          <div className="kpi-value mono">{Number(stats?.trie_node_count || 0).toLocaleString()}</div>
          <div className="kpi-note mono">Max depth: {stats?.trie_max_depth || 0} chars</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Index Build Time</span>
          </div>
          <div className="kpi-value mono">{stats?.build_time_ms ?? 0} ms</div>
          <div className="kpi-note mono">
            Top-K = {stats?.top_k_size || 10} · {Number(stats?.duplicates_merged || 0).toLocaleString()} merged
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="alert alert-success" style={{ marginBottom: "16px" }}>
          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="alert alert-error" style={{ marginBottom: "16px" }}>
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Upload + Validation */}
      <div className="grid-2" style={{ marginBottom: "18px" }}>
        <div className="card">
          <h2 style={{ fontSize: "0.96rem", fontWeight: 600, marginBottom: "8px" }}>
            Upload CSV, TSV, or JSON Dataset
          </h2>
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginBottom: "12px" }}>
            Required fields: <code className="mono">word</code> (non-empty string) and{" "}
            <code className="mono">popularity</code> (number &ge; 0). Optional:{" "}
            <code className="mono">frequency</code>, <code className="mono">score_type</code>.
          </p>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFile(file);
            }}
            style={{
              border: `1.5px dashed ${dragActive ? "var(--accent-cyan)" : "var(--border-subtle)"}`,
              borderRadius: "8px",
              padding: "24px 16px",
              textAlign: "center",
              background: dragActive ? "rgba(6, 182, 212, 0.06)" : "var(--bg-recessed)",
              transition: "all 0.14s ease",
            }}
          >
            <Upload size={22} style={{ color: "var(--accent-sky)", marginBottom: "8px" }} />
            <p style={{ fontSize: "0.88rem", fontWeight: 500 }}>
              {uploading ? "Validating and indexing words..." : "Drop a .csv, .tsv, or .json file here"}
            </p>
            <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "4px" }}>
              Supports 1M+ rows (up to 128 MB UTF-8)
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.json"
              style={{ display: "none" }}
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: "12px" }}
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              Choose File
            </button>
          </div>

          <div style={{ display: "flex", gap: "8px", marginTop: "12px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: "0.78rem" }}
              onClick={() => downloadTextFile("sample_words.csv", SAMPLE_CSV, "text/csv")}
            >
              <Download size={13} />
              <span>Sample CSV</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: "0.78rem" }}
              onClick={() => downloadTextFile("sample_words.json", SAMPLE_JSON, "application/json")}
            >
              <Download size={13} />
              <span>Sample JSON</span>
            </button>
          </div>
        </div>

        {/* Validation Summary */}
        <div className="card">
          <h2 style={{ fontSize: "0.96rem", fontWeight: 600, marginBottom: "10px" }}>
            Ingestion & Validation Summary
          </h2>
          {stats?.validation_summary ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
              {[
                ["Source File", stats.validation_summary.source_name],
                ["Total Rows Read", Number(stats.validation_summary.total_rows_read || 0).toLocaleString()],
                ["Valid Rows", Number(stats.validation_summary.valid_rows || 0).toLocaleString()],
                ["Invalid Rows Skipped", Number(stats.validation_summary.invalid_rows_skipped || 0).toLocaleString()],
                ["Duplicates Merged", Number(stats.validation_summary.duplicates_merged || 0).toLocaleString()],
                ["Unique Words Indexed", Number(stats.validation_summary.unique_words || 0).toLocaleString()],
                ["Corpus vs Synthetic", `${Number(stats.corpus_scored_words || 0).toLocaleString()} / ${Number(stats.synthetic_scored_words || 0).toLocaleString()}`],
                ["Trie Rebuild Time", `${stats.validation_summary.build_time_ms} ms`],
              ].map(([label, val]) => (
                <div
                  key={label}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "7px 10px",
                    background: "var(--bg-recessed)",
                    borderRadius: "6px",
                    fontSize: "0.82rem",
                  }}
                >
                  <span style={{ color: "var(--text-secondary)" }}>{label}</span>
                  <span className="mono" style={{ fontWeight: 600 }}>{val}</span>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ color: "var(--text-muted)" }}>Loading validation summary...</p>
          )}
        </div>
      </div>

      {/* Sample Browser */}
      <div className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            marginBottom: "12px",
            flexWrap: "wrap",
          }}
        >
          <div>
            <h2 style={{ fontSize: "0.96rem", fontWeight: 600 }}>Indexed Word Browser</h2>
            <p style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              Showing {sampleData.entries.length} of {Number(sampleData.total || 0).toLocaleString()} matching words
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setOffset(0);
              loadSample(0, filterQ);
            }}
            style={{ display: "flex", gap: "8px" }}
          >
            <input
              className="input mono"
              style={{ width: "220px" }}
              value={filterQ}
              onChange={(e) => setFilterQ(e.target.value)}
              placeholder="Filter by prefix..."
            />
            <button type="submit" className="btn btn-secondary">
              <Search size={14} />
              <span>Filter</span>
            </button>
          </form>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Word</th>
                <th>Popularity Score</th>
                <th>Corpus Frequency</th>
                <th>Score Type</th>
              </tr>
            </thead>
            <tbody>
              {sampleData.entries.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: "22px" }}>
                    No entries match "{filterQ}".
                  </td>
                </tr>
              ) : (
                sampleData.entries.map((entry, idx) => (
                  <tr key={entry.word}>
                    <td className="mono" style={{ color: "var(--text-muted)" }}>
                      {offset + idx + 1}
                    </td>
                    <td className="mono" style={{ fontWeight: 600 }}>{entry.word}</td>
                    <td className="mono" style={{ color: "var(--accent-sky)" }}>
                      {Number(entry.popularity).toLocaleString()}
                    </td>
                    <td className="mono" style={{ color: "var(--text-secondary)" }}>
                      {Number(entry.frequency || 1).toLocaleString()}
                    </td>
                    <td>
                      <span className={`badge ${entry.score_type === "synthetic" ? "badge-neutral" : "badge-emerald"}`}>
                        {entry.score_type === "synthetic" ? "Synthetic" : "Corpus"}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "12px" }}>
          <span className="mono" style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            Rows {sampleData.total === 0 ? 0 : offset + 1} – {Math.min(offset + limit, sampleData.total)} of{" "}
            {Number(sampleData.total || 0).toLocaleString()}
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={offset === 0}
              onClick={() => {
                const next = Math.max(0, offset - limit);
                setOffset(next);
                loadSample(next, filterQ);
              }}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={offset + limit >= sampleData.total}
              onClick={() => {
                const next = offset + limit;
                setOffset(next);
                loadSample(next, filterQ);
              }}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
