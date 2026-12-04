import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  BrowserTrie,
  binarySearch,
  computeWorkSavedPct,
  createLocalEngine,
  linearSearch,
  parseCsvPayload,
  parseJsonPayload,
} from "../src/services/localEngine.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const datasetPath = path.resolve(__dirname, "../public/data/default_dataset.json");

function loadBundledDataset() {
  const text = fs.readFileSync(datasetPath, "utf8");
  return parseJsonPayload(text);
}

test("BrowserTrie bulkLoad and searchTopK match expected ranking and cache behavior", () => {
  const trie = new BrowserTrie(3);
  const entries = [
    { word: "apple", popularity: 95000, frequency: 120, score_type: "corpus" },
    { word: "application", popularity: 80000, frequency: 90, score_type: "corpus" },
    { word: "apply", popularity: 65000, frequency: 70, score_type: "corpus" },
    { word: "app", popularity: 92000, frequency: 110, score_type: "corpus" },
    { word: "approach", popularity: 58000, frequency: 50, score_type: "corpus" },
    { word: "constructor", popularity: 50000, frequency: 40, score_type: "corpus" },
    { word: "toString", popularity: 30000, frequency: 20, score_type: "corpus" },
  ];
  trie.bulkLoad(entries);

  assert.equal(trie.wordCount, 7);

  // Cached Top-3
  const cached = trie.searchTopK("  APP ", 3);
  assert.equal(cached.query, "app");
  assert.equal(cached.used_top_k_cache, true);
  assert.equal(cached.words_examined, 0);
  assert.equal(cached.prefix_ops, 3);
  assert.equal(cached.total_matches, 5);
  assert.deepEqual(
    cached.suggestions.map((s) => s.word),
    ["apple", "app", "application"]
  );

  // Subtree fallback when limit > topKSize
  const expanded = trie.searchTopK("app", 5);
  assert.equal(expanded.used_top_k_cache, false);
  assert.equal(expanded.words_examined, 5);
  assert.deepEqual(
    expanded.suggestions.map((s) => s.word),
    ["apple", "app", "application", "apply", "approach"]
  );

  // Prototype property word safety
  const protoMatch = trie.searchTopK("constr", 5);
  assert.deepEqual(
    protoMatch.suggestions.map((s) => s.word),
    ["constructor"]
  );
});

test("Local engine loads 55K dataset and preserves Trie, Binary, and Linear parity", async () => {
  const engine = createLocalEngine({
    loadDefaultRecords: async () => loadBundledDataset(),
  });

  const stats = await engine.getStats();
  assert.equal(stats.total_words, 55000);
  assert.equal(stats.runtime_mode, "browser");
  assert.ok(stats.trie_node_count > 55000);

  for (const prefix of ["app", "a", "search", "auto", "pro", "nonexistentxyz"]) {
    const trieTopK = await engine.search(prefix, 10, "trie");
    const binTopK = await engine.search(prefix, 10, "binary");
    const linTopK = await engine.search(prefix, 10, "linear");
    const trieAll = await engine.searchAll(prefix);

    assert.equal(trieTopK.total_matches, binTopK.total_matches);
    assert.equal(trieTopK.total_matches, linTopK.total_matches);
    assert.equal(trieTopK.total_matches, trieAll.total_matches);

    assert.deepEqual(trieTopK.suggestions, binTopK.suggestions);
    assert.deepEqual(trieTopK.suggestions, linTopK.suggestions);
    assert.deepEqual(trieTopK.suggestions, trieAll.suggestions.slice(0, 10));
  }

  assert.equal(computeWorkSavedPct(1000, 50), 95);
});

test("Visualization, benchmarking, upload validation, and rebuild work end-to-end", async () => {
  const engine = createLocalEngine({
    loadDefaultRecords: async () => loadBundledDataset(),
  });

  const viz = await engine.visualizeTrie("app");
  assert.equal(viz.found, true);
  assert.equal(viz.steps.length, 4);
  assert.equal(viz.tree.char, "ROOT");
  assert.equal(viz.traversal_summary.cache_hit, true);

  const deadEnd = await engine.visualizeTrie("zzzqqq");
  assert.equal(deadEnd.found, false);
  assert.equal(deadEnd.total_matches, 0);

  const benchFull = await engine.benchmark("app", null, 3);
  assert.equal(benchFull.dataset_size, 55000);
  assert.equal(benchFull.algorithms.length, 4);
  assert.ok(benchFull.algorithms.every((a) => a.matching_words === benchFull.matching_words));

  const benchSub = await engine.benchmark("app", 10000, 3);
  assert.equal(benchSub.dataset_size, 10000);

  // CSV upload with duplicates and quoted values
  const csv = 'word,popularity,frequency\n"apple",95000,120\napp,92000,110\napple,96000,10\n';
  const uploadRes = await engine.uploadDatasetContent(csv, "custom.csv");
  assert.equal(uploadRes.stats.total_words, 2);
  assert.equal(uploadRes.stats.duplicates_merged, 1);

  const searchAfterUpload = await engine.search("app", 10, "trie");
  assert.equal(searchAfterUpload.suggestions[0].popularity, 96000);

  const sample = await engine.getDatasetSample(10, 0, "app");
  assert.equal(sample.total, 2);

  // Validation errors
  await assert.rejects(() => engine.uploadDatasetContent("", "empty.csv"));
  await assert.rejects(() => engine.uploadDatasetContent("name,score\na,1\n", "bad.csv"));
  await assert.rejects(() => engine.uploadDatasetContent('[{"word":"x","popularity":-1}]', "neg.json"));
  await assert.rejects(() => engine.uploadDatasetContent("{invalid", "bad.json"));

  // Restore default dataset
  const resetRes = await engine.rebuildDataset(true);
  assert.equal(resetRes.stats.total_words, 55000);
});

test("Binary and Linear search handle single-character and empty queries safely", () => {
  const entries = [
    { word: "alpha", popularity: 100, frequency: 1, score_type: "corpus" },
    { word: "beta", popularity: 200, frequency: 2, score_type: "corpus" },
  ];
  const sortedEntries = [...entries];
  const sortedWords = sortedEntries.map((e) => e.word);

  assert.deepEqual(linearSearch(entries, "").suggestions, []);
  assert.deepEqual(binarySearch(sortedEntries, sortedWords, "").suggestions, []);
  assert.equal(parseCsvPayload("word,popularity\ncat,10\n").records.length, 1);
});
