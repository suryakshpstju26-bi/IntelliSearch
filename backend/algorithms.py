"""Independent search algorithm implementations for autocomplete & benchmarking."""

from __future__ import annotations

import heapq
from typing import Any

from trie import Trie, WordEntry


def compute_work_saved_pct(total_words: int, words_examined: int) -> float:
    """
    Compute percentage of work saved compared with scanning every word:
    Work Saved (%) = ((Total Words - Words Examined) / Total Words) * 100
    """
    if total_words <= 0:
        return 0.0
    raw = ((total_words - words_examined) / total_words) * 100.0
    return round(max(0.0, min(100.0, raw)), 2)


def linear_search(
    entries: list[WordEntry],
    raw_prefix: str,
    limit: int | None = None,
) -> dict[str, Any]:
    """
    Linear Search:
    Iterates through every word in the dataset and checks whether it starts with `prefix`.
    Every word in the dataset is examined (`words_examined = len(entries)`).
    """
    prefix = Trie.normalize_text(raw_prefix)
    total_words = len(entries)
    if not prefix:
        return {
            "algorithm": "linear",
            "query": "",
            "suggestions": [],
            "total_matches": 0,
            "total_words": total_words,
            "words_examined": 0,
            "prefix_ops": 0,
            "work_saved_pct": 0.0,
        }

    matches: list[WordEntry] = []
    for entry in entries:
        if entry.word.startswith(prefix):
            matches.append(entry)

    total_matches = len(matches)
    if limit is not None and limit < total_matches:
        ranked = heapq.nlargest(limit, matches, key=lambda e: (e.popularity, e.word))
        ranked.sort(key=lambda e: (-e.popularity, e.word))
    else:
        matches.sort(key=lambda e: (-e.popularity, e.word))
        ranked = matches

    return {
        "algorithm": "linear",
        "query": prefix,
        "suggestions": [e.to_dict() for e in ranked],
        "total_matches": total_matches,
        "total_words": total_words,
        "words_examined": total_words,
        "prefix_ops": 0,
        "work_saved_pct": compute_work_saved_pct(total_words, total_words),
    }


def _lower_bound_prefix(sorted_words: list[str], prefix: str) -> tuple[int, int]:
    """Binary search for first index where word >= prefix. Returns (index, comparisons)."""
    lo, hi = 0, len(sorted_words)
    comparisons = 0
    while lo < hi:
        mid = (lo + hi) // 2
        comparisons += 1
        if sorted_words[mid] < prefix:
            lo = mid + 1
        else:
            hi = mid
    return lo, comparisons


def _upper_bound_prefix(sorted_words: list[str], prefix: str, start_idx: int) -> tuple[int, int]:
    """Binary search from start_idx for first index where word does not start with prefix."""
    upper_sentinel = prefix[:-1] + chr(ord(prefix[-1]) + 1)
    lo, hi = start_idx, len(sorted_words)
    comparisons = 0
    while lo < hi:
        mid = (lo + hi) // 2
        comparisons += 1
        if sorted_words[mid] < upper_sentinel:
            lo = mid + 1
        else:
            hi = mid
    return lo, comparisons


def binary_search(
    sorted_entries: list[WordEntry],
    sorted_words: list[str],
    raw_prefix: str,
    limit: int | None = None,
) -> dict[str, Any]:
    """
    Binary Search:
    Uses an alphabetically sorted word list to locate the [lo, hi) prefix range via
    two binary searches (O(log N) comparisons), then ranks only the matching slice.

    `words_examined` = binary search midpoint comparisons + matching slice entries read.
    """
    prefix = Trie.normalize_text(raw_prefix)
    total_words = len(sorted_entries)
    if not prefix or total_words == 0:
        return {
            "algorithm": "binary",
            "query": prefix,
            "suggestions": [],
            "total_matches": 0,
            "total_words": total_words,
            "words_examined": 0,
            "binary_comparisons": 0,
            "candidates_inspected": 0,
            "prefix_ops": 0,
            "work_saved_pct": 0.0,
        }

    lo, cmp_lo = _lower_bound_prefix(sorted_words, prefix)
    hi, cmp_hi = _upper_bound_prefix(sorted_words, prefix, lo)
    binary_comparisons = cmp_lo + cmp_hi

    matches = sorted_entries[lo:hi]
    total_matches = len(matches)
    words_examined = binary_comparisons + total_matches

    if limit is not None and limit < total_matches:
        ranked = heapq.nlargest(limit, matches, key=lambda e: (e.popularity, e.word))
        ranked.sort(key=lambda e: (-e.popularity, e.word))
    else:
        ranked = sorted(matches, key=lambda e: (-e.popularity, e.word))

    return {
        "algorithm": "binary",
        "query": prefix,
        "suggestions": [e.to_dict() for e in ranked],
        "total_matches": total_matches,
        "total_words": total_words,
        "words_examined": words_examined,
        "binary_comparisons": binary_comparisons,
        "candidates_inspected": total_matches,
        "prefix_ops": 0,
        "work_saved_pct": compute_work_saved_pct(total_words, words_examined),
    }


def trie_search_topk(trie: Trie, raw_prefix: str, limit: int = 10) -> dict[str, Any]:
    """Trie search using per-node cached Top-K suggestions."""
    result = trie.search_top_k(raw_prefix, limit=limit)
    total_words = trie.word_count
    words_examined = result["words_examined"]
    return {
        "algorithm": "trie_topk",
        "query": result["query"],
        "suggestions": result["suggestions"],
        "total_matches": result["total_matches"],
        "total_words": total_words,
        "words_examined": words_examined,
        "prefix_ops": result["prefix_ops"],
        "nodes_visited": result["nodes_visited"],
        "used_top_k_cache": result["used_top_k_cache"],
        "work_saved_pct": compute_work_saved_pct(total_words, words_examined),
    }


def trie_search_all(trie: Trie, raw_prefix: str) -> dict[str, Any]:
    """Trie search retrieving and ranking ALL matching words in the prefix subtree."""
    result = trie.search_all(raw_prefix)
    total_words = trie.word_count
    words_examined = result["words_examined"]
    return {
        "algorithm": "trie_all",
        "query": result["query"],
        "suggestions": result["suggestions"],
        "total_matches": result["total_matches"],
        "total_words": total_words,
        "words_examined": words_examined,
        "prefix_ops": result["prefix_ops"],
        "nodes_visited": result["nodes_visited"],
        "used_top_k_cache": False,
        "work_saved_pct": compute_work_saved_pct(total_words, words_examined),
    }
