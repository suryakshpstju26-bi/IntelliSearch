"""Unit tests for the custom Trie data structure."""

import pytest

from trie import Trie


def _build_sample_trie(top_k_size: int = 10) -> Trie:
    trie = Trie(top_k_size=top_k_size)
    words = [
        ("apple", 95000, 120),
        ("application", 80000, 90),
        ("apply", 65000, 70),
        ("app", 92000, 110),
        ("approach", 58000, 50),
        ("banana", 90000, 100),
        ("band", 45000, 40),
        ("zebra", 15000, 10),
    ]
    for word, pop, freq in words:
        trie.insert(word, pop, freq)
    return trie


def test_trie_insertion_and_contains():
    trie = _build_sample_trie()
    assert trie.word_count == 8
    assert trie.contains("apple") is True
    assert trie.contains("APPLE") is True
    assert trie.contains("app") is True
    assert trie.contains("appl") is False
    assert trie.contains("orange") is False


def test_prefix_multiple_words_and_popularity_ranking():
    trie = _build_sample_trie()
    res = trie.search_top_k("app", limit=10)
    words = [item["word"] for item in res["suggestions"]]
    assert res["total_matches"] == 5
    assert words == ["apple", "app", "application", "apply", "approach"]
    assert res["used_top_k_cache"] is True
    assert res["prefix_ops"] == 3
    assert res["words_examined"] == 0


def test_prefix_single_word_match():
    trie = _build_sample_trie()
    res = trie.search_top_k("zeb", limit=10)
    assert res["total_matches"] == 1
    assert [item["word"] for item in res["suggestions"]] == ["zebra"]


def test_prefix_no_matches():
    trie = _build_sample_trie()
    res = trie.search_top_k("xyz", limit=10)
    assert res["total_matches"] == 0
    assert res["suggestions"] == []

    all_res = trie.search_all("xyz")
    assert all_res["total_matches"] == 0
    assert all_res["suggestions"] == []


def test_short_single_character_prefix():
    trie = _build_sample_trie()
    res = trie.search_top_k("b", limit=10)
    assert res["total_matches"] == 2
    assert [item["word"] for item in res["suggestions"]] == ["banana", "band"]


def test_case_insensitive_search_and_insertion():
    trie = Trie()
    trie.insert("  Apple ", 95000)
    trie.insert("APPLICATION", 80000)
    res = trie.search_top_k("  ApP ", limit=5)
    assert [item["word"] for item in res["suggestions"]] == ["apple", "application"]


def test_empty_and_invalid_input_handled_safely():
    trie = _build_sample_trie()
    assert trie.insert("", 100) is False
    assert trie.insert("   ", 100) is False
    assert trie.insert(None, 100) is False  # type: ignore[arg-type]

    for bad_query in ("", "   ", None):
        res = trie.search_top_k(bad_query)  # type: ignore[arg-type]
        assert res["suggestions"] == []
        assert res["total_matches"] == 0
        all_res = trie.search_all(bad_query)  # type: ignore[arg-type]
        assert all_res["suggestions"] == []


def test_duplicate_word_handling_policies():
    # Default 'max' policy keeps highest popularity and unique word_count
    trie_max = Trie(top_k_size=5, duplicate_policy="max")
    assert trie_max.insert("apple", 50000, 10) is True
    assert trie_max.insert("APPLE", 95000, 5) is False
    assert trie_max.insert("apple", 20000, 2) is False
    assert trie_max.word_count == 1
    res = trie_max.search_top_k("app")
    assert len(res["suggestions"]) == 1
    assert res["suggestions"][0]["popularity"] == 95000
    assert res["suggestions"][0]["frequency"] == 17

    # 'overwrite' lowering popularity should also refresh ancestor top_k cleanly
    trie_ow = Trie(top_k_size=2, duplicate_policy="overwrite")
    trie_ow.insert("alpha", 100)
    trie_ow.insert("alt", 80)
    trie_ow.insert("always", 60)
    trie_ow.insert("alpha", 10)  # lower below 'always'
    top = [x["word"] for x in trie_ow.search_top_k("al", limit=2)["suggestions"]]
    assert top == ["alt", "always"]


def test_topk_cache_and_fallback_when_limit_exceeds_k():
    trie = Trie(top_k_size=3)
    for i in range(1, 8):
        trie.insert(f"app{i}", i * 100)

    cached = trie.search_top_k("app", limit=3)
    assert cached["used_top_k_cache"] is True
    assert [x["word"] for x in cached["suggestions"]] == ["app7", "app6", "app5"]
    assert cached["total_matches"] == 7

    expanded = trie.search_top_k("app", limit=5)
    assert expanded["used_top_k_cache"] is False
    assert [x["word"] for x in expanded["suggestions"]] == [
        "app7",
        "app6",
        "app5",
        "app4",
        "app3",
    ]

    all_matches = trie.search_all("app")
    assert all_matches["total_matches"] == 7
    assert len(all_matches["suggestions"]) == 7


def test_visualize_prefix_structure():
    trie = _build_sample_trie()
    viz = trie.visualize_prefix("app")
    assert viz["query"] == "app"
    assert viz["found"] is True
    assert len(viz["steps"]) == 4  # ROOT, a, p, p
    assert viz["steps"][-1]["prefix_so_far"] == "app"
    assert viz["steps"][-1]["subtree_word_count"] == 5
    assert viz["tree"]["char"] == "ROOT"
    assert viz["total_matches"] == 5
    assert viz["traversal_summary"]["edges_traversed"] == 3
    assert viz["traversal_summary"]["cache_hit"] is True


def test_bulk_load_matches_incremental_insert():
    from trie import WordEntry

    inc = _build_sample_trie(top_k_size=3)
    bulk = Trie(top_k_size=3)
    entries = [
        WordEntry("apple", 95000, 120),
        WordEntry("application", 80000, 90),
        WordEntry("apply", 65000, 70),
        WordEntry("app", 92000, 110),
        WordEntry("approach", 58000, 50),
        WordEntry("banana", 90000, 100),
        WordEntry("band", 45000, 40),
        WordEntry("zebra", 15000, 10),
    ]
    bulk.bulk_load(entries)
    assert bulk.word_count == inc.word_count
    assert bulk.search_top_k("app", limit=3)["suggestions"] == inc.search_top_k("app", limit=3)["suggestions"]
    assert bulk.search_all("app")["suggestions"] == inc.search_all("app")["suggestions"]
