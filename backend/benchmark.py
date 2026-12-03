"""Real-time benchmarking engine comparing Linear, Binary, and Trie search."""

from __future__ import annotations

import time
from typing import Any

from algorithms import binary_search, linear_search, trie_search_all, trie_search_topk
from trie import Trie, WordEntry


def _measure_runs(fn, iterations: int) -> tuple[dict[str, Any], dict[str, float]]:
    """
    Execute `fn()` `iterations` times using time.perf_counter() and return
    (last_result, timing_stats_in_ms).
    """
    # One warm-up call is not included in averages? Actually let's measure all iterations
    # faithfully so cold/warm Python effects aren't hidden, and report avg/min/max.
    times_ms: list[float] = []
    last_result: dict[str, Any] = {}
    for _ in range(iterations):
        start = time.perf_counter()
        last_result = fn()
        elapsed_ms = (time.perf_counter() - start) * 1000.0
        times_ms.append(elapsed_ms)

    avg_ms = sum(times_ms) / len(times_ms)
    return last_result, {
        "avg_ms": round(avg_ms, 4),
        "min_ms": round(min(times_ms), 4),
        "max_ms": round(max(times_ms), 4),
    }


def run_benchmark(
    entries: list[WordEntry],
    sorted_entries: list[WordEntry],
    sorted_words: list[str],
    trie: Trie,
    raw_prefix: str,
    iterations: int = 15,
    top_k_limit: int = 10,
) -> dict[str, Any]:
    """
    Benchmark Linear Search, Binary Search, Trie (Full Subtree), and Trie (Top-K Cached)
    against the exact same dataset and prefix.
    """
    prefix = Trie.normalize_text(raw_prefix)
    iterations = max(1, min(100, int(iterations)))
    total_words = len(entries)

    if not prefix:
        raise ValueError("Search prefix cannot be empty for benchmarking.")

    linear_res, linear_time = _measure_runs(
        lambda: linear_search(entries, prefix),
        iterations,
    )
    binary_res, binary_time = _measure_runs(
        lambda: binary_search(sorted_entries, sorted_words, prefix),
        iterations,
    )
    trie_all_res, trie_all_time = _measure_runs(
        lambda: trie_search_all(trie, prefix),
        iterations,
    )
    trie_topk_res, trie_topk_time = _measure_runs(
        lambda: trie_search_topk(trie, prefix, limit=top_k_limit),
        iterations,
    )

    algorithms = [
        {
            "key": "linear",
            "name": "Linear Search",
            "mode": "Full Dataset Scan",
            "avg_ms": linear_time["avg_ms"],
            "min_ms": linear_time["min_ms"],
            "max_ms": linear_time["max_ms"],
            "words_examined": linear_res["words_examined"],
            "matching_words": linear_res["total_matches"],
            "suggestions_returned": len(linear_res["suggestions"]),
            "prefix_ops": 0,
            "nodes_visited": 0,
            "work_saved_pct": linear_res["work_saved_pct"],
            "examined_definition": "Every word in the dataset tested with startswith(prefix).",
        },
        {
            "key": "binary",
            "name": "Binary Search",
            "mode": "Sorted Array Bounds",
            "avg_ms": binary_time["avg_ms"],
            "min_ms": binary_time["min_ms"],
            "max_ms": binary_time["max_ms"],
            "words_examined": binary_res["words_examined"],
            "binary_comparisons": binary_res["binary_comparisons"],
            "candidates_inspected": binary_res["candidates_inspected"],
            "matching_words": binary_res["total_matches"],
            "suggestions_returned": len(binary_res["suggestions"]),
            "prefix_ops": 0,
            "nodes_visited": 0,
            "work_saved_pct": binary_res["work_saved_pct"],
            "examined_definition": (
                f"{binary_res['binary_comparisons']} O(log N) pivot comparisons + "
                f"{binary_res['candidates_inspected']} matching slice entries."
            ),
        },
        {
            "key": "trie_all",
            "name": "Trie Search (All Matches)",
            "mode": "Prefix Traversal + Subtree Collect",
            "avg_ms": trie_all_time["avg_ms"],
            "min_ms": trie_all_time["min_ms"],
            "max_ms": trie_all_time["max_ms"],
            "words_examined": trie_all_res["words_examined"],
            "matching_words": trie_all_res["total_matches"],
            "suggestions_returned": len(trie_all_res["suggestions"]),
            "prefix_ops": trie_all_res["prefix_ops"],
            "nodes_visited": trie_all_res["nodes_visited"],
            "work_saved_pct": trie_all_res["work_saved_pct"],
            "examined_definition": (
                f"{trie_all_res['prefix_ops']} char edge lookups + "
                f"{trie_all_res['words_examined']} terminal words collected in prefix subtree."
            ),
        },
        {
            "key": "trie_topk",
            "name": f"Trie Search (Top-{top_k_limit} Cached)",
            "mode": "O(L) Cached Top-K",
            "avg_ms": trie_topk_time["avg_ms"],
            "min_ms": trie_topk_time["min_ms"],
            "max_ms": trie_topk_time["max_ms"],
            "words_examined": trie_topk_res["words_examined"],
            "matching_words": trie_topk_res["total_matches"],
            "suggestions_returned": len(trie_topk_res["suggestions"]),
            "prefix_ops": trie_topk_res["prefix_ops"],
            "nodes_visited": trie_topk_res["nodes_visited"],
            "used_top_k_cache": trie_topk_res["used_top_k_cache"],
            "work_saved_pct": trie_topk_res["work_saved_pct"],
            "examined_definition": (
                f"{trie_topk_res['prefix_ops']} char edge lookups; 0 candidate words scanned "
                f"(reads {len(trie_topk_res['suggestions'])} pre-cached top-K entries from prefix node)."
            ),
        },
    ]

    return {
        "query": prefix,
        "dataset_size": total_words,
        "iterations": iterations,
        "top_k_limit": top_k_limit,
        "matching_words": trie_all_res["total_matches"],
        "algorithms": algorithms,
        "top_suggestions": trie_topk_res["suggestions"],
        "methodology": {
            "timer": "time.perf_counter() averaged over all iterations (dataset init excluded)",
            "work_saved_formula": "((Total Words - Words Examined) / Total Words) * 100",
            "notes": (
                "Trie Top-K mode traverses only L = len(prefix) character edges and reads the "
                "precomputed Top-K list at the target node, avoiding subtree scanning. "
                "Trie All mode traverses the matching prefix subtree to collect and rank every match."
            ),
        },
    }
