import React, { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Gauge, Info, Play, Zap } from "lucide-react";
import { api } from "../services/api";

const BAR_COLORS = {
  linear: "#f43f5e",
  binary: "#f59e0b",
  trie_all: "#3b82f6",
  trie_topk: "#06b6d4",
};

const BENCHMARK_TIERS = [
  { value: 10000, label: "10K words" },
  { value: 50000, label: "50K words" },
  { value: 100000, label: "100K words" },
  { value: 250000, label: "250K words" },
  { value: 500000, label: "500K words" },
  { value: 1000000, label: "1M words" },
];

function CustomTooltip({ active, payload, label, unit }) {
  if (!active || !payload || !payload.length) return null;
  const item = payload[0];
  return (
    <div
      style={{
        background: "#0c1220",
        border: "1px solid rgba(148, 163, 184, 0.28)",
        borderRadius: "8px",
        padding: "8px 12px",
        fontSize: "0.8rem",
        color: "#f8fafc",
        boxShadow: "0 10px 24px rgba(0, 0, 0, 0.5)",
      }}
    >
      <div style={{ fontWeight: 600, marginBottom: "3px" }}>{label}</div>
      <div className="mono" style={{ color: "#38bdf8" }}>
        {Number(item.value).toLocaleString()} {unit}
      </div>
    </div>
  );
}

export default function BenchmarkPage({ stats, initialQuery = "app" }) {
  const totalWords = stats?.total_words || 0;
  const [prefix, setPrefix] = useState(initialQuery || "app");
  const [datasetSize, setDatasetSize] = useState("full");
  const [iterations, setIterations] = useState(15);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (initialQuery) setPrefix(initialQuery);
  }, [initialQuery]);

  const executeBenchmark = async (q = prefix, sizeVal = datasetSize, iterVal = iterations) => {
    const cleanQ = q.trim();
    if (!cleanQ) {
      setError("Please enter a non-empty search prefix to benchmark.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const numericSize = sizeVal === "full" ? null : Number(sizeVal);
      const data = await api.benchmark(cleanQ, numericSize, Number(iterVal));
      setReport(data);
    } catch (err) {
      setError(err.message || "Benchmark failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    executeBenchmark(prefix, datasetSize, iterations);
  }, []);

  // Offer 10K, 50K, 100K, 250K, 500K, 1M when available (< totalWords), plus smaller fallback for tiny uploads
  const availableTiers =
    totalWords > 10000
      ? BENCHMARK_TIERS.filter((t) => t.value < totalWords)
      : [1000, 5000]
          .filter((n) => n < totalWords)
          .map((n) => ({ value: n, label: `${n.toLocaleString()} words` }));

  const chartData = (report?.algorithms || []).map((a) => ({
    key: a.key,
    name: a.key === "trie_topk" ? "Trie (Top-K)" : a.key === "trie_all" ? "Trie (All)" : a.name,
    avg_ms: a.avg_ms,
    words_examined: a.words_examined,
    work_saved_pct: a.work_saved_pct,
  }));

  const linearAlgo = report?.algorithms?.find((a) => a.key === "linear");
  const trieTopkAlgo = report?.algorithms?.find((a) => a.key === "trie_topk");
  const speedup =
    linearAlgo && trieTopkAlgo && trieTopkAlgo.avg_ms > 0
      ? (linearAlgo.avg_ms / trieTopkAlgo.avg_ms).toFixed(1)
      : null;

  return (
    <div className="animate-in">
      <div className="section-header">
        <div>
          <div className="page-eyebrow">Empirical Performance Lab</div>
          <h1 className="page-title">Performance Benchmarks</h1>
          <p className="page-subtitle">
            {stats?.runtime_mode === "browser" ? (
              <>
                Live in-browser execution measurements via{" "}
                <code className="mono">performance.now()</code> across identical dataset slices.
              </>
            ) : (
              <>
                Live backend execution measurements via Python&apos;s{" "}
                <code className="mono">time.perf_counter()</code> across identical dataset slices.
              </>
            )}
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="card" style={{ marginBottom: "18px" }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executeBenchmark();
          }}
          style={{ display: "flex", gap: "14px", alignItems: "flex-end", flexWrap: "wrap" }}
        >
          <div style={{ flex: "1 1 220px" }}>
            <label className="field-label">Search Prefix</label>
            <input
              className="input mono"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="e.g. app, a, search, auto"
            />
          </div>

          <div style={{ width: "220px" }}>
            <label className="field-label">Dataset Scale</label>
            <select
              className="select"
              value={datasetSize}
              onChange={(e) => setDatasetSize(e.target.value)}
            >
              {availableTiers.map((tier) => (
                <option key={tier.value} value={String(tier.value)}>
                  {tier.label}
                </option>
              ))}
              <option value="full">
                Full Corpus ({Number(totalWords).toLocaleString()} words)
              </option>
            </select>
          </div>

          <div style={{ width: "145px" }}>
            <label className="field-label">Iterations</label>
            <select
              className="select"
              value={iterations}
              onChange={(e) => setIterations(Number(e.target.value))}
            >
              <option value={5}>5 runs</option>
              <option value={15}>15 runs</option>
              <option value={30}>30 runs</option>
              <option value={50}>50 runs</option>
            </select>
          </div>

          <button type="submit" className="btn btn-primary" disabled={loading}>
            <Play size={14} />
            <span>{loading ? "Measuring..." : "Run Benchmark"}</span>
          </button>
        </form>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: "18px" }}>
          <span>{error}</span>
        </div>
      )}

      {report && (
        <>
          {/* Summary Metrics */}
          <div className="grid-4" style={{ marginBottom: "18px" }}>
            <div className="kpi-card">
              <div className="kpi-label">
                <span>Words Benchmarked</span>
                <Gauge size={14} style={{ color: "var(--accent-sky)" }} />
              </div>
              <div className="kpi-value mono">{report.dataset_size.toLocaleString()}</div>
              <div className="kpi-note mono">
                Prefix "{report.query}" · {report.matching_words.toLocaleString()} matches
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Trie Top-K Latency</span>
                <Zap size={14} style={{ color: "var(--accent-cyan)" }} />
              </div>
              <div className="kpi-value mono" style={{ color: "var(--accent-sky)" }}>
                {trieTopkAlgo?.avg_ms} ms
              </div>
              <div className="kpi-note mono">
                {trieTopkAlgo?.prefix_ops} prefix ops · {trieTopkAlgo?.suggestions_returned} returned
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Linear Scan Latency</span>
              </div>
              <div className="kpi-value mono" style={{ color: "#fb7185" }}>
                {linearAlgo?.avg_ms} ms
              </div>
              <div className="kpi-note mono">
                {linearAlgo?.words_examined.toLocaleString()} words examined
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Trie Top-K Work Saved</span>
              </div>
              <div className="kpi-value mono" style={{ color: "#34d399" }}>
                {trieTopkAlgo?.work_saved_pct}%
              </div>
              <div className="kpi-note mono">
                {speedup ? `${speedup}x faster than Linear` : "Live measured speedup"}
              </div>
            </div>
          </div>

          {/* Charts */}
          <div className="grid-2" style={{ marginBottom: "18px" }}>
            <div className="card">
              <h2 style={{ fontSize: "0.96rem", fontWeight: 600, marginBottom: "2px" }}>
                Execution Time Comparison (ms)
              </h2>
              <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "14px" }}>
                Lower is faster · averaged across {report.iterations} measured runs
              </p>
              <div style={{ width: "100%", height: 270 }}>
                <ResponsiveContainer>
                  <BarChart data={chartData} margin={{ top: 8, right: 14, left: 0, bottom: 6 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} tickLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip content={<CustomTooltip unit="ms" />} cursor={{ fill: "rgba(148,163,184,0.06)" }} />
                    <Bar dataKey="avg_ms" radius={[4, 4, 0, 0]} maxBarSize={58}>
                      {chartData.map((entry) => (
                        <Cell key={entry.key} fill={BAR_COLORS[entry.key] || "#38bdf8"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card">
              <h2 style={{ fontSize: "0.96rem", fontWeight: 600, marginBottom: "2px" }}>
                Candidate Words Examined
              </h2>
              <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "14px" }}>
                Number of dataset entries inspected per query
              </p>
              <div style={{ width: "100%", height: 270 }}>
                <ResponsiveContainer>
                  <BarChart data={chartData} margin={{ top: 8, right: 14, left: 8, bottom: 6 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} tickLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip content={<CustomTooltip unit="words" />} cursor={{ fill: "rgba(148,163,184,0.06)" }} />
                    <Bar dataKey="words_examined" radius={[4, 4, 0, 0]} maxBarSize={58}>
                      {chartData.map((entry) => (
                        <Cell key={entry.key} fill={BAR_COLORS[entry.key] || "#38bdf8"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Comparison Table */}
          <div className="card" style={{ marginBottom: "16px" }}>
            <h2 style={{ fontSize: "0.96rem", fontWeight: 600, marginBottom: "12px" }}>
              Detailed Algorithm Metrics
            </h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Algorithm</th>
                    <th>Avg Time (ms)</th>
                    <th>Min / Max (ms)</th>
                    <th>Prefix Ops</th>
                    <th>Words Examined</th>
                    <th>Matching Words</th>
                    <th>Work Saved</th>
                  </tr>
                </thead>
                <tbody>
                  {report.algorithms.map((algo) => (
                    <tr key={algo.key}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{algo.name}</div>
                        <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                          {algo.examined_definition}
                        </div>
                      </td>
                      <td className="mono" style={{ fontWeight: 600, color: "var(--accent-sky)" }}>
                        {algo.avg_ms}
                      </td>
                      <td className="mono" style={{ color: "var(--text-secondary)" }}>
                        {algo.min_ms} / {algo.max_ms}
                      </td>
                      <td className="mono">{algo.prefix_ops}</td>
                      <td className="mono">{algo.words_examined.toLocaleString()}</td>
                      <td className="mono">
                        {algo.suggestions_returned.toLocaleString()} / {algo.matching_words.toLocaleString()}
                      </td>
                      <td>
                        <span
                          className={`badge mono ${
                            algo.work_saved_pct >= 90
                              ? "badge-emerald"
                              : algo.work_saved_pct > 0
                              ? "badge-cyan"
                              : "badge-amber"
                          }`}
                        >
                          {algo.work_saved_pct}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="alert alert-info">
            <Info size={16} style={{ flexShrink: 0, marginTop: "2px", color: "var(--accent-sky)" }} />
            <div style={{ fontSize: "0.82rem" }}>
              <strong>Measurement Methodology:</strong> {report.methodology.timer}.{" "}
              Formula: <code className="mono">{report.methodology.work_saved_formula}</code>.{" "}
              {report.methodology.notes}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
