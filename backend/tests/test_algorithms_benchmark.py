"""Tests for Linear, Binary, Trie search parity, large dataset (>=50k), and benchmarking."""

import pytest

from algorithms import binary_search, compute_work_saved_pct, linear_search, trie_search_all, trie_search_topk
from benchmark import run_benchmark
from dataset_manager import DatasetManager, DatasetValidationError


@pytest.fixture(scope="module")
def full_manager() -> DatasetManager:
    """Loads the default >= 50,000 word dataset once for the test module."""
    return DatasetManager(top_k_size=10)


def test_large_dataset_has_at_least_500000_words(full_manager: DatasetManager):
    stats = full_manager.get_stats()
    assert stats["total_words"] >= 500000
    assert stats["corpus_scored_words"] > 0
    assert stats["synthetic_scored_words"] >= 0
    assert full_manager.trie.word_count == stats["total_words"]


@pytest.mark.parametrize("prefix", ["app", "a", "search", "trie", "nonexistentxyz"])
def test_all_three_algorithms_return_identical_ranked_results(
    full_manager: DatasetManager, prefix: str
):
    lin = linear_search(full_manager.entries, prefix)
    bin_res = binary_search(full_manager.sorted_entries, full_manager.sorted_words, prefix)
    tri_all = trie_search_all(full_manager.trie, prefix)

    assert lin["total_matches"] == bin_res["total_matches"] == tri_all["total_matches"]
    assert lin["suggestions"] == bin_res["suggestions"] == tri_all["suggestions"]

    tri_topk = trie_search_topk(full_manager.trie, prefix, limit=10)
    assert tri_topk["suggestions"] == tri_all["suggestions"][:10]
    assert tri_topk["total_matches"] == tri_all["total_matches"]


def test_work_saved_formula_and_definitions(full_manager: DatasetManager):
    total = len(full_manager.entries)
    lin = linear_search(full_manager.entries, "app")
    bin_res = binary_search(full_manager.sorted_entries, full_manager.sorted_words, "app")
    tri_all = trie_search_all(full_manager.trie, "app")
    tri_topk = trie_search_topk(full_manager.trie, "app", limit=10)

    assert lin["words_examined"] == total
    assert lin["work_saved_pct"] == 0.0
    assert bin_res["words_examined"] < total
    assert tri_all["words_examined"] == tri_all["total_matches"]
    assert tri_topk["words_examined"] == 0
    assert tri_topk["work_saved_pct"] == 100.0
    assert compute_work_saved_pct(1000, 50) == 95.0


def test_real_benchmark_execution(full_manager: DatasetManager):
    report = run_benchmark(
        entries=full_manager.entries,
        sorted_entries=full_manager.sorted_entries,
        sorted_words=full_manager.sorted_words,
        trie=full_manager.trie,
        raw_prefix="app",
        iterations=5,
    )
    assert report["dataset_size"] >= 500000
    assert len(report["algorithms"]) == 4
    for algo in report["algorithms"]:
        assert algo["avg_ms"] >= 0.0
        assert algo["min_ms"] <= algo["avg_ms"] <= algo["max_ms"]
        assert algo["matching_words"] == report["matching_words"]

    # Also verify subset benchmarking (e.g. 10K and 50K)
    sub_e, sub_se, sub_sw, sub_trie = full_manager.get_benchmark_subset(10000)
    assert len(sub_e) == 10000
    assert sub_trie.word_count == 10000


def test_dataset_upload_validation(tmp_path):
    dummy_path = tmp_path / "mini.json"
    dummy_path.write_text('[{"word": "alpha", "popularity": 100}]', encoding="utf-8")
    mgr = DatasetManager(top_k_size=5, dataset_path=str(dummy_path))

    # Valid CSV upload
    csv_data = "word,popularity,frequency\napple,95000,120\napp,92000,110\napple,96000,10\n"
    stats = mgr.load_uploaded_content(csv_data, "words.csv")
    assert stats["total_words"] == 2
    assert stats["duplicates_merged"] == 1
    assert mgr.trie.search_top_k("app")["suggestions"][0]["popularity"] == 96000

    # Valid JSON upload
    json_data = '[{"word": "banana", "popularity": 500}, {"word": "band", "popularity": 300}]'
    stats2 = mgr.load_uploaded_content(json_data, "words.json")
    assert stats2["total_words"] == 2

    # Invalid uploads
    with pytest.raises(DatasetValidationError):
        mgr.load_uploaded_content("", "empty.csv")

    with pytest.raises(DatasetValidationError):
        mgr.load_uploaded_content("name,score\napple,100\n", "bad_cols.csv")

    with pytest.raises(DatasetValidationError):
        mgr.load_uploaded_content('[{"word": "bad", "popularity": -5}]', "neg.json")

    with pytest.raises(DatasetValidationError):
        mgr.load_uploaded_content("{not valid json", "broken.json")
