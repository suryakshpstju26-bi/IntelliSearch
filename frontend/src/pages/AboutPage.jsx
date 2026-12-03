import React from "react";
import { Cpu, GitBranch, Layers, Search, TrendingUp } from "lucide-react";

const COMPLEXITY_ROWS = [
  {
    algo: "Linear Search",
    lookup: "O(N · L)",
    ranking: "O(M log M)",
    space: "O(N · L)",
    notes: "Scans startswith(prefix) across all N words on every query; work saved = 0%.",
  },
  {
    algo: "Binary Search (Sorted Array)",
    lookup: "O(L · log N)",
    ranking: "O(M log M)",
    space: "O(N · L)",
    notes: "Finds [lo, hi) alphabetical bounds in log N steps, then sorts M matching slices.",
  },
  {
    algo: "Trie (Full Subtree)",
    lookup: "O(L + S)",
    ranking: "O(M log M)",
    space: "O(Nodes)",
    notes: "Walks L prefix characters then traverses subtree S to collect and sort all M matches.",
  },
  {
    algo: "Trie (Cached Top-K)",
    lookup: "O(L)",
    ranking: "O(1) at query",
    space: "O(Nodes · K)",
    notes: "Reads pre-ranked integer word IDs from the prefix node cache without scanning S.",
  },
];

export default function AboutPage() {
  return (
    <div className="animate-in">
      <div className="section-header">
        <div>
          <div className="page-eyebrow">System Design & Complexity</div>
          <h1 className="page-title">DSA Architecture</h1>
          <p className="page-subtitle">
            How IntelliSearch organizes 500,000–1M+ words in memory so autocomplete latency stays independent of corpus size.
          </p>
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: "18px" }}>
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
            <Search size={17} style={{ color: "var(--accent-sky)" }} />
            <h2 style={{ fontSize: "0.98rem", fontWeight: 600 }}>Prefix Autocomplete at Scale</h2>
          </div>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.86rem" }}>
            Autocomplete predicts and ranks candidate completions on every keystroke. As vocabulary
            grows past 500,000 words, brute-force scanning introduces tens of milliseconds of latency per
            keystroke, whereas tree-indexed prefix structures keep lookups sub-millisecond.
          </p>
        </div>

        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
            <GitBranch size={17} style={{ color: "var(--accent-cyan)" }} />
            <h2 style={{ fontSize: "0.98rem", fontWeight: 600 }}>Compact Prefix Tree (Trie)</h2>
          </div>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.86rem" }}>
            Each Trie edge stores a single character so words like <code className="mono">app</code>,{" "}
            <code className="mono">apple</code>, and <code className="mono">application</code> share the
            same prefix path. IntelliSearch uses <code className="mono">__slots__</code> nodes, lazy leaf
            child dictionaries, and compact integer <code className="mono">word_id</code> references to
            minimize RAM across millions of nodes.
          </p>
        </div>

        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
            <TrendingUp size={17} style={{ color: "var(--accent-emerald)" }} />
            <h2 style={{ fontSize: "0.98rem", fontWeight: 600 }}>Corpus Ranking & Top-K Caching</h2>
          </div>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.86rem" }}>
            Short prefixes such as <code className="mono">"a"</code> can match tens of thousands of
            descendants. By pre-sorting entries during <code className="mono">bulk_load</code> and caching
            the Top-K integer word IDs at every node, top-10 queries complete in{" "}
            <code className="mono">O(L)</code> without traversing the subtree.
          </p>
        </div>

        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
            <Layers size={17} style={{ color: "var(--accent-amber)" }} />
            <h2 style={{ fontSize: "0.98rem", fontWeight: 600 }}>Linear vs Binary vs Trie</h2>
          </div>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.86rem" }}>
            <strong>Linear Search</strong> checks every word in the dataset (<code className="mono">O(N·L)</code>).
            <strong> Binary Search</strong> jumps to the alphabetical bounds in{" "}
            <code className="mono">O(L·log N)</code>, yet still must sort all <code className="mono">M</code>{" "}
            matches by popularity. <strong>Trie Top-K</strong> depends solely on prefix length{" "}
            <code className="mono">L</code>.
          </p>
        </div>
      </div>

      <div className="card">
        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
          <Cpu size={17} style={{ color: "var(--accent-sky)" }} />
          <h2 style={{ fontSize: "0.98rem", fontWeight: 600 }}>Time & Space Complexity</h2>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Algorithm</th>
                <th>Prefix Lookup</th>
                <th>Popularity Ranking</th>
                <th>Memory / Space</th>
                <th>Engineering Trade-off</th>
              </tr>
            </thead>
            <tbody>
              {COMPLEXITY_ROWS.map((row) => (
                <tr key={row.algo}>
                  <td style={{ fontWeight: 600 }}>{row.algo}</td>
                  <td className="mono" style={{ color: "var(--accent-sky)" }}>{row.lookup}</td>
                  <td className="mono">{row.ranking}</td>
                  <td className="mono" style={{ color: "var(--text-secondary)" }}>{row.space}</td>
                  <td style={{ color: "var(--text-secondary)" }}>{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "10px" }}>
          Symbols: <code className="mono">N</code> = indexed words,{" "}
          <code className="mono">L</code> = prefix length,{" "}
          <code className="mono">M</code> = matching words,{" "}
          <code className="mono">S</code> = subtree nodes under prefix,{" "}
          <code className="mono">K</code> = cached Top-K size (10).
        </p>
      </div>
    </div>
  );
}
