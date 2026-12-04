/**
 * In-browser IntelliSearch engine mirroring the Python backend:
 * - Memory-compact Trie with per-node Top-K caching
 * - Linear Search, Binary Search, Trie (All), and Trie (Top-K) algorithms
 * - Real-time performance.now() benchmarking across dataset scales
 * - CSV/TSV/JSON upload parsing, validation, deduplication, and index rebuilds
 */

function compareWordsAsc(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareEntriesByRank(a, b) {
  if (b.popularity !== a.popularity) {
    return b.popularity - a.popularity;
  }
  return compareWordsAsc(a.word, b.word);
}

function formatPopularity(pop) {
  const num = Number(pop);
  return Number.isInteger(num) ? num : Math.round(num * 100) / 100;
}

function createWordEntry(word, popularity, frequency = 1, scoreType = "corpus") {
  const popValue = formatPopularity(popularity);
  return {
    word,
    popularity: popValue,
    frequency,
    score_type: scoreType,
  };
}

class TrieNode {
  constructor() {
    this.children = null;
    this.wordId = -1;
    this.subtreeWordCount = 0;
    this.topK = [];
  }
}

export class BrowserTrie {
  constructor(topKSize = 10) {
    if (topKSize < 1) {
      throw new Error("topKSize must be at least 1");
    }
    this.topKSize = topKSize;
    this.root = new TrieNode();
    this.wordCount = 0;
    this.nodeCount = 1;
    this.maxDepth = 0;
    this.duplicatesMerged = 0;

    this._words = [];
    this._pops = [];
    this._freqs = [];
    this._scoreTypes = [];
  }

  static normalizeText(value) {
    if (typeof value !== "string") return "";
    return value.trim().toLowerCase();
  }

  _entryDict(wid) {
    return {
      word: this._words[wid],
      popularity: formatPopularity(this._pops[wid]),
      frequency: this._freqs[wid],
      score_type: this._scoreTypes[wid],
    };
  }

  _compareWordIdsByRank(widA, widB) {
    const popDiff = this._pops[widB] - this._pops[widA];
    if (popDiff !== 0) return popDiff;
    return compareWordsAsc(this._words[widA], this._words[widB]);
  }

  bulkLoad(entries) {
    const sortedByRank = [...entries].sort(compareEntriesByRank);

    const root = this.root;
    const topKSize = this.topKSize;
    const wordsArr = this._words;
    const popsArr = this._pops;
    const freqsArr = this._freqs;
    const typesArr = this._scoreTypes;

    let nodeCount = this.nodeCount;
    let maxDepth = this.maxDepth;
    let wordCount = this.wordCount;

    for (const entry of sortedByRank) {
      const word = entry.word;
      if (!word) continue;

      const wid = wordsArr.length;
      wordsArr.push(word);
      popsArr.push(entry.popularity);
      freqsArr.push(entry.frequency);
      typesArr.push(entry.score_type);

      let current = root;
      current.subtreeWordCount += 1;
      if (current.topK.length < topKSize) {
        current.topK.push(wid);
      }

      for (let i = 0; i < word.length; i++) {
        const ch = word[i];
        let children = current.children;
        let child;
        if (children === null) {
          child = new TrieNode();
          children = new Map();
          children.set(ch, child);
          current.children = children;
          nodeCount += 1;
        } else {
          child = children.get(ch);
          if (child === undefined) {
            child = new TrieNode();
            children.set(ch, child);
            nodeCount += 1;
          }
        }
        current = child;
        current.subtreeWordCount += 1;
        if (current.topK.length < topKSize) {
          current.topK.push(wid);
        }
      }

      current.wordId = wid;
      wordCount += 1;
      if (word.length > maxDepth) {
        maxDepth = word.length;
      }
    }

    this.nodeCount = nodeCount;
    this.maxDepth = maxDepth;
    this.wordCount = wordCount;
  }

  _traversePrefix(rawPrefix) {
    const prefix = BrowserTrie.normalizeText(rawPrefix);
    if (!prefix) {
      return { prefix: "", node: null, ops: 0 };
    }

    let current = this.root;
    let ops = 0;
    for (let i = 0; i < prefix.length; i++) {
      ops += 1;
      const children = current.children;
      if (children === null) {
        return { prefix, node: null, ops };
      }
      const next = children.get(prefix[i]);
      if (next === undefined) {
        return { prefix, node: null, ops };
      }
      current = next;
    }
    return { prefix, node: current, ops };
  }

  _collectSubtreeIds(startNode) {
    const results = [];
    let nodesVisited = 0;
    const stack = [startNode];
    while (stack.length > 0) {
      const node = stack.pop();
      nodesVisited += 1;
      if (node.wordId >= 0) {
        results.push(node.wordId);
      }
      if (node.children !== null) {
        for (const child of node.children.values()) {
          stack.push(child);
        }
      }
    }
    return { results, nodesVisited };
  }

  searchTopK(rawPrefix, limit = null, allowEmpty = false) {
    const effectiveLimit =
      limit === null || limit === undefined ? this.topKSize : Math.max(1, parseInt(limit, 10) || 1);
    const prefix = BrowserTrie.normalizeText(rawPrefix);

    if (!prefix) {
      if (!allowEmpty) {
        return {
          query: "",
          suggestions: [],
          total_matches: 0,
          prefix_ops: 0,
          nodes_visited: 0,
          words_examined: 0,
          used_top_k_cache: true,
        };
      }
      return {
        query: "",
        suggestions: this.root.topK.slice(0, effectiveLimit).map((wid) => this._entryDict(wid)),
        total_matches: this.root.subtreeWordCount,
        prefix_ops: 0,
        nodes_visited: 1,
        words_examined: 0,
        used_top_k_cache: true,
      };
    }

    const { node, ops: prefixOps } = this._traversePrefix(prefix);
    if (node === null) {
      return {
        query: prefix,
        suggestions: [],
        total_matches: 0,
        prefix_ops: prefixOps,
        nodes_visited: prefixOps,
        words_examined: 0,
        used_top_k_cache: true,
      };
    }

    if (effectiveLimit <= this.topKSize) {
      return {
        query: prefix,
        suggestions: node.topK.slice(0, effectiveLimit).map((wid) => this._entryDict(wid)),
        total_matches: node.subtreeWordCount,
        prefix_ops: prefixOps,
        nodes_visited: prefixOps,
        words_examined: 0,
        used_top_k_cache: true,
      };
    }

    const { results: collectedIds, nodesVisited } = this._collectSubtreeIds(node);
    collectedIds.sort((a, b) => this._compareWordIdsByRank(a, b));
    return {
      query: prefix,
      suggestions: collectedIds.slice(0, effectiveLimit).map((wid) => this._entryDict(wid)),
      total_matches: node.subtreeWordCount,
      prefix_ops: prefixOps,
      nodes_visited: prefixOps + nodesVisited,
      words_examined: collectedIds.length,
      used_top_k_cache: false,
    };
  }

  searchAll(rawPrefix, allowEmpty = false) {
    const prefix = BrowserTrie.normalizeText(rawPrefix);
    if (!prefix && !allowEmpty) {
      return {
        query: "",
        suggestions: [],
        total_matches: 0,
        prefix_ops: 0,
        nodes_visited: 0,
        words_examined: 0,
      };
    }

    if (!prefix && allowEmpty) {
      const { results: collectedIds, nodesVisited } = this._collectSubtreeIds(this.root);
      collectedIds.sort((a, b) => this._compareWordIdsByRank(a, b));
      return {
        query: "",
        suggestions: collectedIds.map((wid) => this._entryDict(wid)),
        total_matches: collectedIds.length,
        prefix_ops: 0,
        nodes_visited: nodesVisited,
        words_examined: collectedIds.length,
      };
    }

    const { node, ops: prefixOps } = this._traversePrefix(prefix);
    if (node === null) {
      return {
        query: prefix,
        suggestions: [],
        total_matches: 0,
        prefix_ops: prefixOps,
        nodes_visited: prefixOps,
        words_examined: 0,
      };
    }

    const { results: collectedIds, nodesVisited: subtreeNodes } = this._collectSubtreeIds(node);
    collectedIds.sort((a, b) => this._compareWordIdsByRank(a, b));
    return {
      query: prefix,
      suggestions: collectedIds.map((wid) => this._entryDict(wid)),
      total_matches: collectedIds.length,
      prefix_ops: prefixOps,
      nodes_visited: prefixOps + subtreeNodes,
      words_examined: collectedIds.length,
    };
  }

  visualizePrefix(rawPrefix, maxChildren = 5, maxSubtreeDepth = 4) {
    const prefix = BrowserTrie.normalizeText(rawPrefix);

    const nodePop = (node) => (node.wordId >= 0 ? this._pops[node.wordId] : 0);
    const nodePopDisplay = (node) => formatPopularity(nodePop(node));
    const nodeWord = (node) => (node.wordId >= 0 ? this._words[node.wordId] : null);

    const steps = [
      {
        step: 0,
        char: "ROOT",
        prefix_so_far: "",
        found: true,
        is_end: this.root.wordId >= 0,
        word: nodeWord(this.root),
        popularity: nodePopDisplay(this.root),
        subtree_word_count: this.root.subtreeWordCount,
        branch_count: this.root.children ? this.root.children.size : 0,
        top_k: this.root.topK.slice(0, 5).map((wid) => this._entryDict(wid)),
      },
    ];

    let current = this.root;
    const pathChars = [];
    let found = true;

    for (let idx = 1; idx <= prefix.length; idx++) {
      const ch = prefix[idx - 1];
      if (!current || !current.children) {
        found = false;
        current = null;
        steps.push({
          step: idx,
          char: ch,
          prefix_so_far: prefix.slice(0, idx),
          found: false,
          is_end: false,
          word: null,
          popularity: 0,
          subtree_word_count: 0,
          branch_count: 0,
          top_k: [],
        });
        continue;
      }

      const nextNode = current.children.get(ch);
      if (nextNode === undefined) {
        found = false;
        current = null;
        steps.push({
          step: idx,
          char: ch,
          prefix_so_far: prefix.slice(0, idx),
          found: false,
          is_end: false,
          word: null,
          popularity: 0,
          subtree_word_count: 0,
          branch_count: 0,
          top_k: [],
        });
      } else {
        current = nextNode;
        pathChars.push(ch);
        steps.push({
          step: idx,
          char: ch,
          prefix_so_far: prefix.slice(0, idx),
          found: true,
          is_end: current.wordId >= 0,
          word: nodeWord(current),
          popularity: nodePopDisplay(current),
          subtree_word_count: current.subtreeWordCount,
          branch_count: current.children ? current.children.size : 0,
          top_k: current.topK.slice(0, 5).map((wid) => this._entryDict(wid)),
        });
      }
    }

    const childTopPop = (childNode) =>
      childNode.topK.length > 0 ? this._pops[childNode.topK[0]] : nodePop(childNode);

    const compareChildEntries = ([chA, nodeA], [chB, nodeB]) => {
      const popDiff = childTopPop(nodeB) - childTopPop(nodeA);
      if (popDiff !== 0) return popDiff;
      return compareWordsAsc(chA, chB);
    };

    const buildSubtreeView = (node, nodeChar, nodePrefix, depthRemaining, isOnPath) => {
      const childrenEntries = node.children ? Array.from(node.children.entries()) : [];
      childrenEntries.sort(compareChildEntries);
      const childrenPayload = [];
      if (depthRemaining > 0) {
        for (const [chKey, childNode] of childrenEntries.slice(0, maxChildren)) {
          childrenPayload.push(
            buildSubtreeView(
              childNode,
              chKey,
              nodePrefix + chKey,
              depthRemaining - 1,
              false
            )
          );
        }
      }
      return {
        id: nodePrefix || "ROOT",
        char: nodeChar,
        prefix: nodePrefix,
        is_end: node.wordId >= 0,
        word: nodeWord(node),
        popularity: nodePopDisplay(node),
        subtree_word_count: node.subtreeWordCount,
        on_path: isOnPath,
        is_target: Boolean(prefix && nodePrefix === prefix),
        total_children: childrenEntries.length,
        top_k: node.topK.slice(0, 5).map((wid) => this._entryDict(wid)),
        children: childrenPayload,
      };
    };

    const buildPathTree = (depthIdx, node, nodeChar, nodePrefix) => {
      const targetCh = depthIdx < pathChars.length ? pathChars[depthIdx] : null;
      if (targetCh === null) {
        return buildSubtreeView(node, nodeChar, nodePrefix, maxSubtreeDepth, true);
      }

      const childrenEntries = node.children ? Array.from(node.children.entries()) : [];
      childrenEntries.sort((a, b) => {
        const aIsTarget = a[0] === targetCh ? 0 : 1;
        const bIsTarget = b[0] === targetCh ? 0 : 1;
        if (aIsTarget !== bIsTarget) return aIsTarget - bIsTarget;
        return compareChildEntries(a, b);
      });

      const limitHere = Math.max(2, Math.min(maxChildren, 4));
      const childrenPayload = [];
      for (const [chKey, childNode] of childrenEntries.slice(0, limitHere)) {
        if (chKey === targetCh) {
          childrenPayload.push(
            buildPathTree(depthIdx + 1, childNode, chKey, nodePrefix + chKey)
          );
        } else {
          childrenPayload.push(
            buildSubtreeView(childNode, chKey, nodePrefix + chKey, 1, false)
          );
        }
      }

      return {
        id: nodePrefix || "ROOT",
        char: nodeChar,
        prefix: nodePrefix,
        is_end: node.wordId >= 0,
        word: nodeWord(node),
        popularity: nodePopDisplay(node),
        subtree_word_count: node.subtreeWordCount,
        on_path: true,
        is_target: false,
        total_children: childrenEntries.length,
        top_k: node.topK.slice(0, 5).map((wid) => this._entryDict(wid)),
        children: childrenPayload,
      };
    };

    const treePayload = buildPathTree(0, this.root, "ROOT", "");
    const matchesResult = prefix
      ? this.searchTopK(prefix, 20)
      : { suggestions: [], total_matches: 0, prefix_ops: 0 };
    const finalStep = steps[steps.length - 1] || null;

    return {
      query: prefix,
      found: prefix ? found : true,
      steps,
      tree: treePayload,
      matches: matchesResult.suggestions,
      total_matches: matchesResult.total_matches,
      traversal_summary: {
        total_dataset_words: this.wordCount,
        prefix_length: prefix.length,
        edges_traversed: pathChars.length,
        subtree_candidates: finalStep && found ? finalStep.subtree_word_count : 0,
        top_k_cache_size: this.topKSize,
        cache_hit: Boolean(prefix && found),
      },
    };
  }
}

export function computeWorkSavedPct(totalWords, wordsExamined) {
  if (totalWords <= 0) return 0.0;
  const raw = ((totalWords - wordsExamined) / totalWords) * 100.0;
  return Math.round(Math.max(0.0, Math.min(100.0, raw)) * 100) / 100;
}

export function linearSearch(entries, rawPrefix, limit = null) {
  const prefix = BrowserTrie.normalizeText(rawPrefix);
  const totalWords = entries.length;
  if (!prefix) {
    return {
      algorithm: "linear",
      query: "",
      suggestions: [],
      total_matches: 0,
      total_words: totalWords,
      words_examined: 0,
      prefix_ops: 0,
      work_saved_pct: 0.0,
    };
  }

  const matches = [];
  for (let i = 0; i < totalWords; i++) {
    const entry = entries[i];
    if (entry.word.startsWith(prefix)) {
      matches.push(entry);
    }
  }

  const totalMatches = matches.length;
  matches.sort(compareEntriesByRank);
  const ranked = limit !== null && limit < totalMatches ? matches.slice(0, limit) : matches;

  return {
    algorithm: "linear",
    query: prefix,
    suggestions: ranked,
    total_matches: totalMatches,
    total_words: totalWords,
    words_examined: totalWords,
    prefix_ops: 0,
    work_saved_pct: computeWorkSavedPct(totalWords, totalWords),
  };
}

function lowerBoundPrefix(sortedWords, prefix) {
  let lo = 0;
  let hi = sortedWords.length;
  let comparisons = 0;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    comparisons += 1;
    if (sortedWords[mid] < prefix) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return { index: lo, comparisons };
}

function upperBoundPrefix(sortedWords, prefix, startIdx) {
  const lastCode = prefix.charCodeAt(prefix.length - 1);
  if (lastCode >= 0xffff) {
    let idx = startIdx;
    let comparisons = 0;
    while (idx < sortedWords.length && sortedWords[idx].startsWith(prefix)) {
      comparisons += 1;
      idx += 1;
    }
    return { index: idx, comparisons };
  }

  const upperSentinel = prefix.slice(0, -1) + String.fromCharCode(lastCode + 1);
  let lo = startIdx;
  let hi = sortedWords.length;
  let comparisons = 0;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    comparisons += 1;
    if (sortedWords[mid] < upperSentinel) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return { index: lo, comparisons };
}

export function binarySearch(sortedEntries, sortedWords, rawPrefix, limit = null) {
  const prefix = BrowserTrie.normalizeText(rawPrefix);
  const totalWords = sortedEntries.length;
  if (!prefix || totalWords === 0) {
    return {
      algorithm: "binary",
      query: prefix,
      suggestions: [],
      total_matches: 0,
      total_words: totalWords,
      words_examined: 0,
      binary_comparisons: 0,
      candidates_inspected: 0,
      prefix_ops: 0,
      work_saved_pct: 0.0,
    };
  }

  const { index: lo, comparisons: cmpLo } = lowerBoundPrefix(sortedWords, prefix);
  const { index: hi, comparisons: cmpHi } = upperBoundPrefix(sortedWords, prefix, lo);
  const binaryComparisons = cmpLo + cmpHi;

  const matches = sortedEntries.slice(lo, hi);
  const totalMatches = matches.length;
  const wordsExamined = binaryComparisons + totalMatches;

  matches.sort(compareEntriesByRank);
  const ranked = limit !== null && limit < totalMatches ? matches.slice(0, limit) : matches;

  return {
    algorithm: "binary",
    query: prefix,
    suggestions: ranked,
    total_matches: totalMatches,
    total_words: totalWords,
    words_examined: wordsExamined,
    binary_comparisons: binaryComparisons,
    candidates_inspected: totalMatches,
    prefix_ops: 0,
    work_saved_pct: computeWorkSavedPct(totalWords, wordsExamined),
  };
}

export function trieSearchTopk(trie, rawPrefix, limit = 10) {
  const result = trie.searchTopK(rawPrefix, limit);
  const totalWords = trie.wordCount;
  const wordsExamined = result.words_examined;
  return {
    algorithm: "trie_topk",
    query: result.query,
    suggestions: result.suggestions,
    total_matches: result.total_matches,
    total_words: totalWords,
    words_examined: wordsExamined,
    prefix_ops: result.prefix_ops,
    nodes_visited: result.nodes_visited,
    used_top_k_cache: result.used_top_k_cache,
    work_saved_pct: computeWorkSavedPct(totalWords, wordsExamined),
  };
}

export function trieSearchAll(trie, rawPrefix) {
  const result = trie.searchAll(rawPrefix);
  const totalWords = trie.wordCount;
  const wordsExamined = result.words_examined;
  return {
    algorithm: "trie_all",
    query: result.query,
    suggestions: result.suggestions,
    total_matches: result.total_matches,
    total_words: totalWords,
    words_examined: wordsExamined,
    prefix_ops: result.prefix_ops,
    nodes_visited: result.nodes_visited,
    used_top_k_cache: false,
    work_saved_pct: computeWorkSavedPct(totalWords, wordsExamined),
  };
}

function roundMs(value) {
  return Math.round(value * 10000) / 10000;
}

function measureRuns(fn, iterations) {
  const timesMs = [];
  let lastResult = {};
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    lastResult = fn();
    const elapsedMs = Math.max(0, performance.now() - start);
    timesMs.push(elapsedMs);
  }
  const avgMs = timesMs.reduce((acc, v) => acc + v, 0) / timesMs.length;
  return {
    lastResult,
    timing: {
      avg_ms: roundMs(avgMs),
      min_ms: roundMs(Math.min(...timesMs)),
      max_ms: roundMs(Math.max(...timesMs)),
    },
  };
}

export function runBenchmark({
  entries,
  sortedEntries,
  sortedWords,
  trie,
  rawPrefix,
  iterations = 15,
  topKLimit = 10,
}) {
  const prefix = BrowserTrie.normalizeText(rawPrefix);
  const clampedIterations = Math.max(1, Math.min(100, parseInt(iterations, 10) || 15));
  const totalWords = entries.length;

  if (!prefix) {
    throw new Error("Search prefix cannot be empty for benchmarking.");
  }

  const { lastResult: linearRes, timing: linearTime } = measureRuns(
    () => linearSearch(entries, prefix),
    clampedIterations
  );
  const { lastResult: binaryRes, timing: binaryTime } = measureRuns(
    () => binarySearch(sortedEntries, sortedWords, prefix),
    clampedIterations
  );
  const { lastResult: trieAllRes, timing: trieAllTime } = measureRuns(
    () => trieSearchAll(trie, prefix),
    clampedIterations
  );
  const { lastResult: trieTopkRes, timing: trieTopkTime } = measureRuns(
    () => trieSearchTopk(trie, prefix, topKLimit),
    clampedIterations
  );

  const algorithms = [
    {
      key: "linear",
      name: "Linear Search",
      mode: "Full Dataset Scan",
      avg_ms: linearTime.avg_ms,
      min_ms: linearTime.min_ms,
      max_ms: linearTime.max_ms,
      words_examined: linearRes.words_examined,
      matching_words: linearRes.total_matches,
      suggestions_returned: linearRes.suggestions.length,
      prefix_ops: 0,
      nodes_visited: 0,
      work_saved_pct: linearRes.work_saved_pct,
      examined_definition: "Every word in the dataset tested with startsWith(prefix).",
    },
    {
      key: "binary",
      name: "Binary Search",
      mode: "Sorted Array Bounds",
      avg_ms: binaryTime.avg_ms,
      min_ms: binaryTime.min_ms,
      max_ms: binaryTime.max_ms,
      words_examined: binaryRes.words_examined,
      binary_comparisons: binaryRes.binary_comparisons,
      candidates_inspected: binaryRes.candidates_inspected,
      matching_words: binaryRes.total_matches,
      suggestions_returned: binaryRes.suggestions.length,
      prefix_ops: 0,
      nodes_visited: 0,
      work_saved_pct: binaryRes.work_saved_pct,
      examined_definition: `${binaryRes.binary_comparisons} O(log N) pivot comparisons + ${binaryRes.candidates_inspected} matching slice entries.`,
    },
    {
      key: "trie_all",
      name: "Trie Search (All Matches)",
      mode: "Prefix Traversal + Subtree Collect",
      avg_ms: trieAllTime.avg_ms,
      min_ms: trieAllTime.min_ms,
      max_ms: trieAllTime.max_ms,
      words_examined: trieAllRes.words_examined,
      matching_words: trieAllRes.total_matches,
      suggestions_returned: trieAllRes.suggestions.length,
      prefix_ops: trieAllRes.prefix_ops,
      nodes_visited: trieAllRes.nodes_visited,
      work_saved_pct: trieAllRes.work_saved_pct,
      examined_definition: `${trieAllRes.prefix_ops} char edge lookups + ${trieAllRes.words_examined} terminal words collected in prefix subtree.`,
    },
    {
      key: "trie_topk",
      name: `Trie Search (Top-${topKLimit} Cached)`,
      mode: "O(L) Cached Top-K",
      avg_ms: trieTopkTime.avg_ms,
      min_ms: trieTopkTime.min_ms,
      max_ms: trieTopkTime.max_ms,
      words_examined: trieTopkRes.words_examined,
      matching_words: trieTopkRes.total_matches,
      suggestions_returned: trieTopkRes.suggestions.length,
      prefix_ops: trieTopkRes.prefix_ops,
      nodes_visited: trieTopkRes.nodes_visited,
      used_top_k_cache: trieTopkRes.used_top_k_cache,
      work_saved_pct: trieTopkRes.work_saved_pct,
      examined_definition: `${trieTopkRes.prefix_ops} char edge lookups; 0 candidate words scanned (reads ${trieTopkRes.suggestions.length} pre-cached top-K entries from prefix node).`,
    },
  ];

  return {
    query: prefix,
    dataset_size: totalWords,
    iterations: clampedIterations,
    top_k_limit: topKLimit,
    matching_words: trieAllRes.total_matches,
    algorithms,
    top_suggestions: trieTopkRes.suggestions,
    methodology: {
      timer: "performance.now() averaged over all iterations (dataset init excluded)",
      work_saved_formula: "((Total Words - Words Examined) / Total Words) * 100",
      notes:
        "Trie Top-K mode traverses only L = len(prefix) character edges and reads the precomputed Top-K list at the target node, avoiding subtree scanning. Trie All mode traverses the matching prefix subtree to collect and rank every match.",
    },
  };
}

function parseNumber(value, fieldName, allowNone = false) {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
    if (allowNone) return null;
    throw new Error(`Missing ${fieldName}`);
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid negative/NaN ${fieldName}`);
  }
  return num;
}

function splitDelimitedLine(line, delimiter) {
  if (delimiter === "\t" && !line.includes('"')) {
    return line.split("\t");
  }
  const cells = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

export function parseJsonPayload(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON syntax: ${err.message}`);
  }

  let items;
  if (Array.isArray(payload)) {
    items = payload;
  } else if (payload && typeof payload === "object") {
    if (Array.isArray(payload.words)) {
      items = payload.words;
    } else if (Array.isArray(payload.data)) {
      items = payload.data;
    } else {
      throw new Error("JSON object must contain a 'words' or 'data' array of word objects.");
    }
  } else {
    throw new Error("JSON payload must be an array of word objects.");
  }

  if (items.length === 0) {
    throw new Error("Uploaded JSON dataset is empty.");
  }

  const valid = [];
  let invalidRows = 0;
  for (const row of items) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      invalidRows += 1;
      continue;
    }
    const rawWord = row.word;
    if (typeof rawWord !== "string" || !rawWord.trim()) {
      invalidRows += 1;
      continue;
    }
    let pop;
    let freq;
    try {
      pop = parseNumber(row.popularity, "popularity", false);
      const freqRaw = parseNumber(row.frequency, "frequency", true);
      freq = freqRaw !== null ? Math.floor(freqRaw) : Math.max(1, Math.floor(pop / 100));
    } catch {
      invalidRows += 1;
      continue;
    }

    const stype = String(row.score_type || "corpus").trim().toLowerCase();
    valid.push({
      word: rawWord.trim().toLowerCase(),
      popularity: pop,
      frequency: Math.max(1, freq),
      score_type: stype === "synthetic" ? "synthetic" : "corpus",
    });
  }

  if (valid.length === 0) {
    throw new Error(
      "No valid records found. Each entry requires non-empty string 'word' and numeric 'popularity' >= 0."
    );
  }

  return { records: valid, totalRows: items.length, invalidRows };
}

export function parseCsvPayload(text, delimiter = ",") {
  const cleaned = text.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    throw new Error("Uploaded CSV file is empty.");
  }

  const lines = cleaned.split(/\r?\n/);
  if (lines.length === 0 || !lines[0].trim()) {
    throw new Error("CSV file is missing a header row.");
  }

  const rawHeaders = splitDelimitedLine(lines[0], delimiter);
  const colIndex = {};
  rawHeaders.forEach((name, idx) => {
    const key = name.trim().toLowerCase();
    if (key && !(key in colIndex)) {
      colIndex[key] = idx;
    }
  });

  if (!("word" in colIndex) || !("popularity" in colIndex)) {
    throw new Error("CSV header must include 'word' and 'popularity' columns (optional: 'frequency').");
  }

  const wordIdx = colIndex.word;
  const popIdx = colIndex.popularity;
  const freqIdx = "frequency" in colIndex ? colIndex.frequency : -1;
  const typeIdx = "score_type" in colIndex ? colIndex.score_type : -1;

  const valid = [];
  let totalRows = 0;
  let invalidRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    totalRows += 1;
    const cells = splitDelimitedLine(line, delimiter);
    const rawWord = cells[wordIdx];
    if (typeof rawWord !== "string" || !rawWord.trim()) {
      invalidRows += 1;
      continue;
    }
    let pop;
    let freq;
    try {
      pop = parseNumber(cells[popIdx], "popularity", false);
      const freqRaw = freqIdx >= 0 ? parseNumber(cells[freqIdx], "frequency", true) : null;
      freq = freqRaw !== null ? Math.floor(freqRaw) : Math.max(1, Math.floor(pop / 100));
    } catch {
      invalidRows += 1;
      continue;
    }

    const rawType = typeIdx >= 0 ? cells[typeIdx] : "corpus";
    const stype = String(rawType || "corpus").trim().toLowerCase();
    valid.push({
      word: rawWord.trim().toLowerCase(),
      popularity: pop,
      frequency: Math.max(1, freq),
      score_type: stype === "synthetic" ? "synthetic" : "corpus",
    });
  }

  if (valid.length === 0) {
    throw new Error(
      "No valid rows found in CSV. Ensure 'word' is non-empty and 'popularity' is a non-negative number."
    );
  }

  return { records: valid, totalRows, invalidRows };
}

async function fetchDefaultDatasetRecords() {
  const baseHref = typeof document !== "undefined" ? document.baseURI : "http://localhost/";
  const url = new URL("data/default_dataset.json", baseHref).href;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to fetch bundled dataset (${resp.status})`);
  }
  const rawText = await resp.text();
  return parseJsonPayload(rawText);
}

export function createLocalEngine({
  topKSize = 10,
  loadDefaultRecords = fetchDefaultDatasetRecords,
} = {}) {
  const MAX_CACHED_SUBSETS = 2;

  let entries = [];
  let sortedEntries = [];
  let sortedWords = [];
  let trie = new BrowserTrie(topKSize);
  let sourceName = "default_dataset.json";
  let lastLoadedAt = "";
  let buildTimeMs = 0;
  let corpusScoredWords = 0;
  let syntheticScoredWords = 0;
  let validationSummary = {};
  const subsetCache = new Map();

  const telemetry = {
    searches_performed: 0,
    total_response_time_ms: 0,
    current_algorithm: "trie",
  };

  let initPromise = null;

  function recordSearch(algoName, elapsedMs) {
    telemetry.searches_performed += 1;
    telemetry.total_response_time_ms += elapsedMs;
    telemetry.current_algorithm = algoName;
  }

  function getDatasetStats() {
    const count = telemetry.searches_performed;
    const avgMs = count > 0 ? telemetry.total_response_time_ms / count : 0;
    return {
      total_words: entries.length,
      trie_node_count: trie.nodeCount,
      trie_max_depth: trie.maxDepth,
      top_k_size: topKSize,
      duplicates_merged: trie.duplicatesMerged,
      corpus_scored_words: corpusScoredWords,
      synthetic_scored_words: syntheticScoredWords,
      source_name: sourceName,
      last_loaded_at: lastLoadedAt,
      build_time_ms: buildTimeMs,
      validation_summary: validationSummary,
      searches_performed: count,
      average_response_time_ms: roundMs(avgMs),
      current_algorithm: telemetry.current_algorithm,
      runtime_mode: "browser",
    };
  }

  function indexEntries(nextEntries, nextSourceName, totalRowsRead, invalidRows, duplicatesMerged, startTime) {
    subsetCache.clear();

    const newTrie = new BrowserTrie(topKSize);
    newTrie.duplicatesMerged = duplicatesMerged;
    newTrie.bulkLoad(nextEntries);

    const nextSortedEntries = [...nextEntries].sort((a, b) => compareWordsAsc(a.word, b.word));
    const nextSortedWords = nextSortedEntries.map((e) => e.word);

    let corpusCount = 0;
    for (const entry of nextEntries) {
      if (entry.score_type === "corpus") {
        corpusCount += 1;
      }
    }
    const syntheticCount = nextEntries.length - corpusCount;
    const elapsedMs = Math.round((performance.now() - startTime) * 100) / 100;

    entries = nextEntries;
    sortedEntries = nextSortedEntries;
    sortedWords = nextSortedWords;
    trie = newTrie;
    sourceName = nextSourceName;
    lastLoadedAt = new Date().toISOString();
    buildTimeMs = elapsedMs;
    corpusScoredWords = corpusCount;
    syntheticScoredWords = syntheticCount;
    validationSummary = {
      source_name: nextSourceName,
      total_rows_read: totalRowsRead,
      valid_rows: totalRowsRead - invalidRows,
      invalid_rows_skipped: invalidRows,
      duplicates_merged: duplicatesMerged,
      unique_words: nextEntries.length,
      corpus_scored_words: corpusCount,
      synthetic_scored_words: syntheticCount,
      build_time_ms: elapsedMs,
    };

    return getDatasetStats();
  }

  function applyRecords(records, nextSourceName, totalRowsRead, invalidRows) {
    const startTime = performance.now();
    const deduped = new Map();
    let duplicatesMerged = 0;

    for (const rec of records) {
      const word = BrowserTrie.normalizeText(rec.word);
      if (!word) continue;
      const pop = Math.max(0, Number(rec.popularity) || 0);
      const freq = Math.max(1, parseInt(rec.frequency, 10) || 1);
      const stype = String(rec.score_type || "corpus");

      const existing = deduped.get(word);
      if (existing === undefined) {
        deduped.set(word, createWordEntry(word, pop, freq, stype));
      } else {
        duplicatesMerged += 1;
        if (pop > existing.popularity) {
          existing.popularity = formatPopularity(pop);
          existing.score_type = stype;
        }
        existing.frequency += freq;
      }
    }

    return indexEntries(
      Array.from(deduped.values()),
      nextSourceName,
      totalRowsRead,
      invalidRows,
      duplicatesMerged,
      startTime
    );
  }

  async function loadDefaultDataset() {
    const { records, totalRows, invalidRows } = await loadDefaultRecords();
    return applyRecords(records, "default_dataset.json", totalRows, invalidRows);
  }

  async function ensureReady() {
    if (!initPromise) {
      initPromise = loadDefaultDataset().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    await initPromise;
  }

  function getBenchmarkSubset(requestedSize) {
    const total = entries.length;
    if (!requestedSize || requestedSize >= total || requestedSize <= 0) {
      return { entries, sortedEntries, sortedWords, trie };
    }

    const size = Math.max(1, parseInt(requestedSize, 10));
    if (subsetCache.has(size)) {
      const bundle = subsetCache.get(size);
      subsetCache.delete(size);
      subsetCache.set(size, bundle);
      return bundle;
    }

    const subEntries = entries.slice(0, size);
    const subSortedEntries = [...subEntries].sort((a, b) => compareWordsAsc(a.word, b.word));
    const subSortedWords = subSortedEntries.map((e) => e.word);
    const subTrie = new BrowserTrie(topKSize);
    subTrie.bulkLoad(subEntries);

    if (subsetCache.size >= MAX_CACHED_SUBSETS) {
      const oldestKey = subsetCache.keys().next().value;
      subsetCache.delete(oldestKey);
    }

    const bundle = {
      entries: subEntries,
      sortedEntries: subSortedEntries,
      sortedWords: subSortedWords,
      trie: subTrie,
    };
    subsetCache.set(size, bundle);
    return bundle;
  }

  return {
    async getHealth() {
      await ensureReady();
      return {
        status: "ok",
        service: "IntelliSearch Browser Engine",
        total_words: entries.length,
        trie_ready: trie.wordCount === entries.length,
        runtime_mode: "browser",
      };
    },

    async getStats() {
      await ensureReady();
      return getDatasetStats();
    },

    async search(query = "", limit = 10, algo = "trie") {
      await ensureReady();
      const normAlgo = String(algo || "trie").trim().toLowerCase();
      if (!["trie", "trie_topk", "binary", "linear"].includes(normAlgo)) {
        throw new Error("Invalid 'algo'. Must be 'trie', 'binary', or 'linear'.");
      }

      const parsedLimit = parseInt(limit, 10);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 250) {
        throw new Error("Query parameter 'limit' must be between 1 and 250.");
      }

      const start = performance.now();
      let result;
      let algoLabel;
      if (normAlgo === "trie" || normAlgo === "trie_topk") {
        result = trieSearchTopk(trie, query, parsedLimit);
        algoLabel = "trie";
      } else if (normAlgo === "binary") {
        result = binarySearch(sortedEntries, sortedWords, query, parsedLimit);
        algoLabel = "binary";
      } else {
        result = linearSearch(entries, query, parsedLimit);
        algoLabel = "linear";
      }
      const elapsedMs = roundMs(Math.max(0, performance.now() - start));

      if (result.query) {
        recordSearch(algoLabel, elapsedMs);
      }

      return {
        query: result.query,
        suggestions: result.suggestions,
        total_matches: result.total_matches,
        algorithm: algoLabel,
        response_time_ms: elapsedMs,
        words_examined: result.words_examined,
        prefix_ops: result.prefix_ops ?? 0,
        used_top_k_cache: result.used_top_k_cache ?? false,
        work_saved_pct: result.work_saved_pct ?? 0.0,
      };
    },

    async searchAll(query = "") {
      await ensureReady();
      const start = performance.now();
      const result = trieSearchAll(trie, query);
      const elapsedMs = roundMs(Math.max(0, performance.now() - start));

      if (result.query) {
        recordSearch("trie_all", elapsedMs);
      }

      return {
        query: result.query,
        suggestions: result.suggestions,
        total_matches: result.total_matches,
        algorithm: "trie_all",
        response_time_ms: elapsedMs,
        words_examined: result.words_examined,
        prefix_ops: result.prefix_ops,
        nodes_visited: result.nodes_visited,
        work_saved_pct: result.work_saved_pct,
      };
    },

    async benchmark(query = "", size = null, iterations = 15) {
      await ensureReady();
      const subset = getBenchmarkSubset(size);
      return runBenchmark({
        entries: subset.entries,
        sortedEntries: subset.sortedEntries,
        sortedWords: subset.sortedWords,
        trie: subset.trie,
        rawPrefix: query,
        iterations,
        topKLimit: topKSize,
      });
    },

    async visualizeTrie(query = "") {
      await ensureReady();
      return trie.visualizePrefix(query);
    },

    async getDatasetSample(limit = 25, offset = 0, query = "") {
      await ensureReady();
      const safeLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
      const safeOffset = Math.max(0, parseInt(offset, 10) || 0);
      const q = BrowserTrie.normalizeText(query);
      const filtered = q ? entries.filter((e) => e.word.startsWith(q)) : entries;
      const page = filtered.slice(safeOffset, safeOffset + safeLimit);
      return {
        entries: page,
        total: filtered.length,
        limit: safeLimit,
        offset: safeOffset,
      };
    },

    async uploadDatasetContent(textContent, filename = "uploaded.csv") {
      await ensureReady();
      const lowerName = String(filename || "").toLowerCase();
      let parsed;
      if (lowerName.endsWith(".json")) {
        parsed = parseJsonPayload(textContent);
      } else if (lowerName.endsWith(".tsv")) {
        parsed = parseCsvPayload(textContent, "\t");
      } else if (lowerName.endsWith(".csv")) {
        parsed = parseCsvPayload(textContent, ",");
      } else if (textContent.trimStart().startsWith("[") || textContent.trimStart().startsWith("{")) {
        parsed = parseJsonPayload(textContent);
      } else {
        parsed = parseCsvPayload(textContent, ",");
      }

      const updatedStats = applyRecords(
        parsed.records,
        filename || "uploaded_dataset",
        parsed.totalRows,
        parsed.invalidRows
      );

      return {
        message: `Loaded ${updatedStats.total_words} unique words from ${filename} and rebuilt Trie.`,
        stats: updatedStats,
      };
    },

    async uploadDatasetFile(file) {
      if (!file) {
        throw new Error("No file selected.");
      }
      if (file.size === 0) {
        throw new Error("Uploaded file is empty.");
      }
      const textContent = await file.text();
      return this.uploadDatasetContent(textContent, file.name || "dataset.csv");
    },

    async rebuildDataset(resetDefault = false) {
      await ensureReady();
      if (resetDefault) {
        const updatedStats = await loadDefaultDataset();
        return {
          message: "Restored default dataset and rebuilt Trie.",
          stats: updatedStats,
        };
      }
      const startTime = performance.now();
      const updatedStats = indexEntries(
        [...entries],
        sourceName,
        entries.length,
        0,
        trie.duplicatesMerged,
        startTime
      );
      return {
        message: "Rebuilt Trie and sorted search index from active dataset.",
        stats: updatedStats,
      };
    },
  };
}

export const localEngine = createLocalEngine();
