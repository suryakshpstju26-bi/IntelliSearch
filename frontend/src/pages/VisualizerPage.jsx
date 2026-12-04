import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  GitBranch,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Search,
  Zap,
} from "lucide-react";
import { api } from "../services/api";
import TrieTreeSvg from "../components/TrieTreeSvg";

function buildSandboxTree(items, activeWord = "", activeDepth = null) {
  const root = {
    id: "ROOT",
    char: "ROOT",
    prefix: "",
    is_end: false,
    word: null,
    popularity: 0,
    subtree_word_count: 0,
    on_path: activeWord !== "",
    is_target: false,
    total_children: 0,
    top_k: [],
    childrenMap: new Map(),
  };

  for (const entry of items) {
    const word = entry.word.trim().toLowerCase();
    const pop = Number(entry.popularity) || 0;
    if (!word) continue;

    let curr = root;
    const path = [root];
    for (let i = 0; i < word.length; i++) {
      const ch = word[i];
      if (!curr.childrenMap.has(ch)) {
        curr.childrenMap.set(ch, {
          id: word.slice(0, i + 1),
          char: ch,
          prefix: word.slice(0, i + 1),
          is_end: false,
          word: null,
          popularity: 0,
          subtree_word_count: 0,
          on_path: false,
          is_target: false,
          total_children: 0,
          top_k: [],
          childrenMap: new Map(),
        });
      }
      curr = curr.childrenMap.get(ch);
      path.push(curr);
    }

    const isNew = !curr.is_end;
    curr.is_end = true;
    curr.word = word;
    curr.popularity = Math.max(curr.popularity, pop);

    for (const node of path) {
      if (isNew) node.subtree_word_count += 1;
      const filtered = node.top_k.filter((x) => x.word !== word);
      filtered.push({ word, popularity: curr.popularity });
      filtered.sort((a, b) => b.popularity - a.popularity || a.word.localeCompare(b.word));
      node.top_k = filtered.slice(0, 5);
    }
  }

  function finalize(node) {
    const children = Array.from(node.childrenMap.values())
      .sort((a, b) => a.char.localeCompare(b.char))
      .map(finalize);
    const onPath =
      activeWord &&
      activeWord.startsWith(node.prefix) &&
      (activeDepth === null || node.prefix.length <= activeDepth);
    return {
      ...node,
      on_path: Boolean(onPath),
      is_target: Boolean(
        activeWord && node.prefix === activeWord.slice(0, activeDepth ?? activeWord.length)
      ),
      total_children: children.length,
      children,
    };
  }

  return finalize(root);
}

const PRESET_SANDBOX_WORDS = [
  { word: "app", popularity: 92000 },
  { word: "apple", popularity: 95000 },
  { word: "apply", popularity: 65000 },
  { word: "apt", popularity: 48000 },
  { word: "bat", popularity: 72000 },
];

export default function VisualizerPage({ initialQuery = "app" }) {
  const [mode, setMode] = useState("live");

  const [prefix, setPrefix] = useState(initialQuery || "app");
  const [vizData, setVizData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedNode, setSelectedNode] = useState(null);

  const [sandboxWords, setSandboxWords] = useState([
    { word: "app", popularity: 92000 },
    { word: "apple", popularity: 95000 },
    { word: "apply", popularity: 65000 },
  ]);
  const [newWord, setNewWord] = useState("apt");
  const [newPop, setNewPop] = useState("70000");
  const [sandboxAnimWord, setSandboxAnimWord] = useState("");
  const [sandboxAnimDepth, setSandboxAnimDepth] = useState(null);
  const [sandboxSelectedNode, setSandboxSelectedNode] = useState(null);

  useEffect(() => {
    if (initialQuery) setPrefix(initialQuery);
  }, [initialQuery]);

  const fetchVisualization = async (q) => {
    setLoading(true);
    setError("");
    try {
      const data = await api.visualizeTrie(q);
      setVizData(data);
      const lastStep = Math.max(0, (data.steps?.length || 1) - 1);
      setStepIndex(lastStep);
      setIsPlaying(false);
      setSelectedNode(null);
    } catch (err) {
      setError(err.message || "Failed to load Trie visualization");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVisualization(prefix);
  }, []);

  useEffect(() => {
    if (!isPlaying || !vizData?.steps?.length) return;
    if (stepIndex >= vizData.steps.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => setStepIndex((prev) => prev + 1), 600);
    return () => clearTimeout(timer);
  }, [isPlaying, stepIndex, vizData]);

  useEffect(() => {
    if (!sandboxAnimWord || sandboxAnimDepth === null) return;
    if (sandboxAnimDepth >= sandboxAnimWord.length) return;
    const timer = setTimeout(() => setSandboxAnimDepth((prev) => prev + 1), 520);
    return () => clearTimeout(timer);
  }, [sandboxAnimWord, sandboxAnimDepth]);

  const activeStep = vizData?.steps?.[stepIndex] || null;
  const sandboxTree = useMemo(
    () => buildSandboxTree(sandboxWords, sandboxAnimWord, sandboxAnimDepth),
    [sandboxWords, sandboxAnimWord, sandboxAnimDepth]
  );

  const handleSandboxInsert = (e) => {
    e.preventDefault();
    const clean = newWord.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const pop = Math.max(0, Number(newPop) || 1000);
    if (!clean) return;
    setSandboxWords((prev) => {
      const filtered = prev.filter((item) => item.word !== clean);
      return [...filtered, { word: clean, popularity: pop }];
    });
    setSandboxAnimWord(clean);
    setSandboxAnimDepth(0);
    setNewWord("");
  };

  const totalDatasetWords = vizData?.traversal_summary?.total_dataset_words || 0;

  return (
    <div className="animate-in">
      <div className="section-header">
        <div>
          <div className="page-eyebrow">Data Structure Inspection</div>
          <h1 className="page-title">Trie Visualizer</h1>
          <p className="page-subtitle">
            Bounded prefix-neighborhood rendering for large corpora, shared prefix compression, and Top-K cache inspection.
          </p>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={`segmented-btn ${mode === "live" ? "active" : ""}`}
            onClick={() => setMode("live")}
          >
            Live Dataset Explorer
          </button>
          <button
            type="button"
            className={`segmented-btn ${mode === "sandbox" ? "active" : ""}`}
            onClick={() => setMode("sandbox")}
          >
            Insertion Sandbox
          </button>
        </div>
      </div>

      {mode === "live" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Controls */}
          <div className="card">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchVisualization(prefix);
              }}
              style={{ display: "flex", gap: "12px", alignItems: "flex-end", flexWrap: "wrap" }}
            >
              <div style={{ flex: "1 1 260px" }}>
                <label htmlFor="viz-prefix" className="field-label">
                  Prefix to Trace
                </label>
                <input
                  id="viz-prefix"
                  className="input mono"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="e.g. app, search, alg, auto"
                />
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  <Search size={14} />
                  <span>{loading ? "Tracing..." : "Visualize Prefix"}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={!vizData?.steps?.length}
                  onClick={() => {
                    setStepIndex(0);
                    setIsPlaying(true);
                  }}
                >
                  <Play size={14} />
                  <span>Step Playback</span>
                </button>
              </div>
            </form>

            {/* Shared Prefix Funnel */}
            {vizData?.steps?.length > 0 && (
              <div
                style={{
                  marginTop: "16px",
                  paddingTop: "14px",
                  borderTop: "1px solid var(--border-hairline)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: "10px",
                    flexWrap: "wrap",
                    gap: "8px",
                  }}
                >
                  <span style={{ fontSize: "0.75rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-secondary)", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    <Layers size={13} style={{ color: "var(--accent-cyan)" }} />
                    Shared Prefix Funnel (How Common Prefixes Narrow Search Space)
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: "4px 8px" }}
                      disabled={stepIndex <= 0}
                      onClick={() => {
                        setIsPlaying(false);
                        setStepIndex((s) => Math.max(0, s - 1));
                      }}
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="mono" style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                      Step {stepIndex}/{vizData.steps.length - 1}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: "4px 8px" }}
                      disabled={stepIndex >= vizData.steps.length - 1}
                      onClick={() => {
                        setIsPlaying(false);
                        setStepIndex((s) => Math.min(vizData.steps.length - 1, s + 1));
                      }}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "8px", overflowX: "auto", paddingBottom: "4px" }}>
                  {vizData.steps.map((st, idx) => {
                    const isCurrent = idx === stepIndex;
                    return (
                      <button
                        key={st.step}
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setStepIndex(idx);
                          setSelectedNode(null);
                        }}
                        style={{
                          textAlign: "left",
                          padding: "8px 12px",
                          minWidth: "136px",
                          borderRadius: "6px",
                          cursor: "pointer",
                          border: `1px solid ${
                            isCurrent
                              ? "var(--accent-cyan)"
                              : st.found
                              ? "var(--border-hairline)"
                              : "rgba(244,63,94,0.35)"
                          }`,
                          background: isCurrent ? "rgba(6, 182, 212, 0.1)" : "var(--bg-recessed)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <div className="mono" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                          Step {st.step} · {st.char === "ROOT" ? "ROOT" : `edge '${st.char}'`}
                        </div>
                        <div className="mono" style={{ fontWeight: 700, fontSize: "0.9rem", color: st.found ? "var(--accent-sky)" : "#fb7185", marginTop: "2px" }}>
                          {st.prefix_so_far || "ROOT"}
                        </div>
                        <div className="mono" style={{ fontSize: "0.74rem", color: "var(--text-secondary)", marginTop: "2px" }}>
                          {st.found
                            ? `${Number(st.subtree_word_count).toLocaleString()} shared words`
                            : "Dead end"}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {/* Explanation Banner for Traversal & Top-K Retrieval */}
          {vizData && (
            <div className="alert alert-info">
              <Zap size={16} style={{ flexShrink: 0, marginTop: "2px", color: "var(--accent-cyan)" }} />
              <div style={{ fontSize: "0.84rem" }}>
                <strong>Traversal & Top-K Retrieval:</strong> Starting from <code className="mono">ROOT</code>{" "}
                ({Number(totalDatasetWords).toLocaleString()} words), IntelliSearch follows{" "}
                <code className="mono">{vizData.traversal_summary?.edges_traversed ?? 0}</code> character edge
                {vizData.traversal_summary?.edges_traversed === 1 ? "" : "s"} to node{" "}
                <code className="mono">"{vizData.query || "ROOT"}"</code>.{" "}
                {vizData.found && vizData.query ? (
                  <>
                    Although <strong className="mono">{Number(vizData.total_matches).toLocaleString()}</strong> words
                    share this subtree, the top {Math.min(10, vizData.total_matches)} suggestions are read
                    directly from this node&apos;s pre-cached <code className="mono">top_k</code> list in{" "}
                    <code className="mono">O(L)</code> time without scanning descendant nodes.
                  </>
                ) : (
                  <>Prefix path ended without a matching branch—returning 0 suggestions immediately.</>
                )}
              </div>
            </div>
          )}

          {/* Tree + Node Inspector */}
          <div className="grid-2" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(270px, 1fr)" }}>
            <div className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", gap: "8px", flexWrap: "wrap" }}>
                <h2 style={{ fontSize: "0.96rem", fontWeight: 600 }}>Bounded Prefix Tree View</h2>
                <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "0.74rem", color: "var(--text-secondary)" }}>
                  <span>
                    <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#06b6d4", marginRight: 5 }} />
                    Prefix Path
                  </span>
                  <span>
                    <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", border: "1.5px solid #10b981", marginRight: 5 }} />
                    Terminal Word
                  </span>
                </div>
              </div>
              <TrieTreeSvg
                tree={vizData?.tree}
                activeStepPrefix={activeStep?.found ? activeStep.prefix_so_far : ""}
                selectedNodeId={selectedNode?.id}
                onSelectNode={(node) => setSelectedNode(node)}
              />
              <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: "8px" }}>
                Only the local prefix neighborhood and top-ranked branches are rendered to keep large 500K–1M+ corpora responsive. Click any node to inspect its cache.
              </p>
            </div>

            <div className="card">
              <h2 style={{ fontSize: "0.96rem", fontWeight: 600, marginBottom: "12px" }}>
                {selectedNode ? "Selected Node Cache" : "Active Step State"}
              </h2>

              {(() => {
                const info = selectedNode || activeStep;
                if (!info) {
                  return <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Trace a prefix to inspect node state.</p>;
                }
                const prefixVal = selectedNode ? selectedNode.prefix : activeStep.prefix_so_far;
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "var(--bg-recessed)", borderRadius: "6px" }}>
                      <span style={{ color: "var(--text-secondary)", fontSize: "0.82rem" }}>Node Prefix</span>
                      <span className="mono" style={{ fontWeight: 600, color: "var(--accent-sky)" }}>
                        {prefixVal || "ROOT"}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "var(--bg-recessed)", borderRadius: "6px" }}>
                      <span style={{ color: "var(--text-secondary)", fontSize: "0.82rem" }}>Terminal Word</span>
                      <span className={`badge ${info.is_end ? "badge-emerald" : "badge-neutral"}`}>
                        {info.is_end ? info.word : "Intermediate"}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "var(--bg-recessed)", borderRadius: "6px" }}>
                      <span style={{ color: "var(--text-secondary)", fontSize: "0.82rem" }}>Shared Words</span>
                      <span className="mono" style={{ fontWeight: 600 }}>
                        {Number(info.subtree_word_count || 0).toLocaleString()}
                      </span>
                    </div>

                    <div style={{ marginTop: "6px" }}>
                      <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginBottom: "6px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                        Pre-Cached Top-K at Node
                      </div>
                      {(info.top_k || []).length === 0 ? (
                        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>No cached entries.</div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                          {info.top_k.map((item) => (
                            <div
                              key={item.word}
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                padding: "6px 10px",
                                borderRadius: "6px",
                                background: "var(--bg-recessed)",
                                border: "1px solid var(--border-hairline)",
                                fontSize: "0.8rem",
                              }}
                            >
                              <span className="mono">{item.word}</span>
                              <span className="mono" style={{ color: "var(--accent-sky)" }}>
                                {Number(item.popularity).toLocaleString()}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Matching Suggestions */}
          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
              <h2 style={{ fontSize: "0.96rem", fontWeight: 600 }}>
                Top Ranked Matches for "{vizData?.query || ""}"
              </h2>
              <span className="badge badge-emerald mono">
                {Number(vizData?.total_matches || 0).toLocaleString()} total matches in subtree
              </span>
            </div>

            {!vizData?.matches?.length ? (
              <p style={{ color: "var(--text-muted)", fontSize: "0.86rem" }}>
                No matching words found in the Trie for this prefix.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Word</th>
                      <th>Popularity Score</th>
                      <th>Score Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vizData.matches.map((m, idx) => (
                      <tr key={m.word}>
                        <td className="mono" style={{ color: "var(--text-muted)" }}>#{idx + 1}</td>
                        <td className="mono" style={{ fontWeight: 600 }}>{m.word}</td>
                        <td className="mono" style={{ color: "var(--accent-sky)" }}>{Number(m.popularity).toLocaleString()}</td>
                        <td>
                          <span className={`badge ${m.score_type === "synthetic" ? "badge-neutral" : "badge-emerald"}`}>
                            {m.score_type === "synthetic" ? "Synthetic" : "Corpus"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Insertion Sandbox */
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="card">
            <form
              onSubmit={handleSandboxInsert}
              style={{ display: "flex", gap: "12px", alignItems: "flex-end", flexWrap: "wrap" }}
            >
              <div style={{ flex: "1 1 200px" }}>
                <label className="field-label">Word to Insert</label>
                <input
                  className="input mono"
                  value={newWord}
                  onChange={(e) => setNewWord(e.target.value)}
                  placeholder="e.g. apt, banana, code"
                />
              </div>
              <div style={{ width: "160px" }}>
                <label className="field-label">Popularity Score</label>
                <input
                  type="number"
                  min="0"
                  className="input mono"
                  value={newPop}
                  onChange={(e) => setNewPop(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={14} />
                <span>Insert Character-by-Character</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setSandboxWords([]);
                  setSandboxAnimWord("");
                  setSandboxAnimDepth(null);
                  setSandboxSelectedNode(null);
                }}
              >
                <RotateCcw size={14} />
                <span>Clear</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setSandboxWords(PRESET_SANDBOX_WORDS);
                  setSandboxAnimWord("apple");
                  setSandboxAnimDepth(0);
                }}
              >
                Load Presets
              </button>
            </form>

            {sandboxAnimWord && (
              <div className="alert alert-info" style={{ marginTop: "12px" }}>
                <span>
                  Inserting <strong className="mono">"{sandboxAnimWord}"</strong> — step{" "}
                  <strong className="mono">{Math.min(sandboxAnimDepth ?? 0, sandboxAnimWord.length)}</strong> /{" "}
                  <strong className="mono">{sandboxAnimWord.length}</strong> (
                  {sandboxAnimDepth >= sandboxAnimWord.length
                    ? "Marked terminal node and updated ancestor Top-K caches."
                    : `Traversing / allocating edge '${sandboxAnimWord[sandboxAnimDepth]}'`}
                  )
                </span>
              </div>
            )}
          </div>

          <div className="grid-2" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(270px, 1fr)" }}>
            <div className="card">
              <h2 style={{ fontSize: "0.96rem", fontWeight: 600, marginBottom: "10px" }}>
                Sandbox Trie ({sandboxWords.length} words)
              </h2>
              <TrieTreeSvg
                tree={sandboxTree}
                activeStepPrefix={
                  sandboxAnimWord
                    ? sandboxAnimWord.slice(0, sandboxAnimDepth ?? sandboxAnimWord.length)
                    : null
                }
                selectedNodeId={sandboxSelectedNode?.id}
                onSelectNode={(n) => setSandboxSelectedNode(n)}
              />
            </div>

            <div className="card">
              <h2 style={{ fontSize: "0.96rem", fontWeight: 600, marginBottom: "10px" }}>
                Sandbox Words & Node Cache
              </h2>
              {sandboxSelectedNode && (
                <div style={{ marginBottom: "12px", padding: "10px", background: "var(--bg-recessed)", borderRadius: "6px", border: "1px solid var(--border-hairline)" }}>
                  <div className="mono" style={{ fontSize: "0.8rem", color: "var(--accent-sky)", fontWeight: 600 }}>
                    Node: {sandboxSelectedNode.prefix || "ROOT"}
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "4px" }}>
                    Cached Top-K: {(sandboxSelectedNode.top_k || []).map((x) => `${x.word} (${x.popularity})`).join(", ") || "None"}
                  </div>
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {sandboxWords.map((w) => (
                  <div
                    key={w.word}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "7px 10px",
                      borderRadius: "6px",
                      background: "var(--bg-recessed)",
                      border: "1px solid var(--border-hairline)",
                    }}
                  >
                    <span className="mono">{w.word}</span>
                    <span className="mono" style={{ color: "var(--accent-sky)" }}>
                      {Number(w.popularity).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
