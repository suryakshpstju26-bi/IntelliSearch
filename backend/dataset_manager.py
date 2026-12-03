"""Dataset loading, public corpus ingestion, validation, and index management."""

from __future__ import annotations

import csv
import gc
import hashlib
import io
import json
import math
import os
import re
import time
import urllib.request
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Any

from trie import Trie, WordEntry

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
DEFAULT_DATASET_PATH = os.path.join(DATA_DIR, "default_dataset.tsv")


def _resolve_default_dataset_path() -> str:
    """Resolve the default dataset path, allowing an env override for constrained hosts."""
    configured = os.environ.get("INTELLISEARCH_DATASET_PATH", "").strip()
    if not configured:
        return DEFAULT_DATASET_PATH
    if os.path.isabs(configured):
        return configured
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), configured)

# Legitimate public English & frequency corpora
NORVIG_CORPUS_URL = "https://norvig.com/ngrams/count_1w.txt"
DWYL_ALPHA_URL = "https://raw.githubusercontent.com/dwyl/english-words/master/words_alpha.txt"
HERMIT_EN_FULL_URL = (
    "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_full.txt"
)

VALID_WORD_RE = re.compile(r"^[a-z]{2,26}$")

# Supplemental domain vocabulary across technology, science, business, education, geography, sports
DOMAIN_VOCABULARY: list[tuple[str, int, int, str]] = [
    ("intellisearch", 99500, 1500, "synthetic"),
    ("autocomplete", 68000, 92000, "corpus"),
    ("datastructure", 34000, 12000, "synthetic"),
    ("microservice", 42000, 28000, "synthetic"),
    ("microservices", 44000, 31000, "synthetic"),
    ("kubernetes", 46000, 38000, "synthetic"),
    ("typescript", 48000, 44000, "synthetic"),
    ("pytorch", 45000, 35000, "synthetic"),
    ("tensorflow", 43500, 30000, "synthetic"),
    ("neuroscience", 41000, 24000, "corpus"),
    ("astrophysics", 39000, 19000, "corpus"),
    ("macroeconomics", 36000, 14000, "corpus"),
    ("microeconomics", 35500, 13500, "corpus"),
    ("biodiversity", 40500, 22000, "corpus"),
    ("thermodynamics", 38500, 18000, "corpus"),
    ("photosynthesis", 37500, 16500, "corpus"),
    ("geopolitics", 37000, 15500, "corpus"),
    ("cybersecurity", 47000, 41000, "synthetic"),
    ("bioinformatics", 35000, 12500, "corpus"),
    ("telemedicine", 33000, 9800, "synthetic"),
    ("decathlon", 28000, 6200, "corpus"),
    ("triathlon", 31500, 8900, "corpus"),
    ("badminton", 34500, 11800, "corpus"),
]


def _synthetic_dictionary_score(word: str) -> tuple[int, int]:
    """
    Deterministic, clearly labelled synthetic score for dictionary words
    that lack real corpus frequency counts. Ranges from 20 to 190 so real
    corpus-scored terms rank higher naturally.
    """
    digest = hashlib.blake2b(word.encode("utf-8"), digest_size=2).digest()
    jitter = int.from_bytes(digest, "big") % 60
    length_bonus = max(0, (14 - len(word)) * 9)
    pop = max(20, min(195, 25 + length_bonus + jitter))
    return pop, max(1, pop // 10)


def _fetch_text_lines(url: str, timeout: int = 45) -> list[str]:
    req = urllib.request.Request(url, headers={"User-Agent": "IntelliSearch-DatasetBuilder/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="ignore").splitlines()


def build_public_corpus_dataset(output_path: str = DEFAULT_DATASET_PATH) -> int:
    """
    Download and merge legitimate public English wordlists and frequency corpora
    (Norvig Google Web Corpus + DWYL English Words + OpenSubtitles FrequencyWords)
    into a clean, deduplicated TSV file with 500,000+ unique words.
    """
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    # word -> (popularity, frequency, score_type)
    merged: dict[str, tuple[float, int, str]] = {}

    # 1. Google Web Corpus (Peter Norvig 1/3M frequency list) — real corpus counts
    for line in _fetch_text_lines(NORVIG_CORPUS_URL):
        parts = line.split("\t")
        if len(parts) < 2:
            continue
        word = parts[0].strip().lower()
        if not VALID_WORD_RE.match(word):
            continue
        try:
            count = int(parts[1])
        except ValueError:
            continue
        if count <= 0:
            continue
        popularity = int(round((count ** 0.35) * 100))
        merged[word] = (popularity, count, "corpus")

    # 2. OpenSubtitles English FrequencyWords (freq >= 3 to exclude noisy single typos)
    for line in _fetch_text_lines(HERMIT_EN_FULL_URL):
        parts = line.strip().split()
        if len(parts) < 2:
            continue
        word = parts[0].strip().lower()
        if not VALID_WORD_RE.match(word):
            continue
        try:
            count = int(parts[1])
        except ValueError:
            continue
        if count < 3:
            continue
        if word not in merged:
            popularity = min(35000, max(200, int(round((count ** 0.42) * 45))))
            merged[word] = (popularity, count, "corpus")

    # 3. DWYL English dictionary (words_alpha.txt) — synthetic score where no corpus count exists
    for line in _fetch_text_lines(DWYL_ALPHA_URL):
        word = line.strip().lower()
        if not VALID_WORD_RE.match(word):
            continue
        if word not in merged:
            pop, freq = _synthetic_dictionary_score(word)
            merged[word] = (pop, freq, "synthetic")

    # 4. Ensure key multi-domain terms exist (preserving real corpus scores if present)
    for word, pop, freq, stype in DOMAIN_VOCABULARY:
        clean = word.strip().lower()
        if clean not in merged:
            merged[clean] = (pop, freq, stype)

    # Sort descending by popularity so benchmark subsets always include common words
    ordered = sorted(merged.items(), key=lambda kv: (-kv[1][0], kv[0]))

    with open(output_path, "w", encoding="utf-8", newline="") as f:
        f.write("word\tpopularity\tfrequency\tscore_type\n")
        for word, (pop, freq, stype) in ordered:
            f.write(f"{word}\t{int(pop)}\t{int(freq)}\t{stype}\n")

    return len(ordered)


class DatasetValidationError(ValueError):
    """Raised when an uploaded CSV, TSV, or JSON dataset fails validation."""


class DatasetManager:
    """
    Manages dataset loading, validation, Trie indexing, sorted array indexing,
    and LRU-cached benchmark subset indexes for 500K–1M+ words.
    """

    MAX_CACHED_SUBSETS = 2

    def __init__(self, top_k_size: int = 10, dataset_path: str | None = None) -> None:
        resolved_path = dataset_path if dataset_path is not None else _resolve_default_dataset_path()
        self.top_k_size = top_k_size
        self.dataset_path = resolved_path
        self.entries: list[WordEntry] = []
        self.sorted_entries: list[WordEntry] = []
        self.sorted_words: list[str] = []
        self.trie: Trie = Trie(top_k_size=top_k_size)
        self.source_name: str = os.path.basename(resolved_path)
        self.last_loaded_at: str = ""
        self.build_time_ms: float = 0.0
        self.corpus_scored_words: int = 0
        self.synthetic_scored_words: int = 0
        self.validation_summary: dict[str, Any] = {}
        self._subset_cache: OrderedDict[
            int, tuple[list[WordEntry], list[WordEntry], list[str], Trie]
        ] = OrderedDict()

        self.load_default_dataset()

    def load_default_dataset(self) -> dict[str, Any]:
        """Load the default dataset (building the 500K+ public corpus TSV if missing)."""
        if not os.path.exists(self.dataset_path):
            if self.dataset_path.endswith(".tsv"):
                build_public_corpus_dataset(self.dataset_path)
            else:
                raise FileNotFoundError(f"Dataset file not found: {self.dataset_path}")

        if self.dataset_path.endswith(".tsv"):
            return self._load_tsv_file(self.dataset_path)

        with open(self.dataset_path, "r", encoding="utf-8") as f:
            raw_text = f.read()
        if self.dataset_path.endswith(".csv"):
            records, total_rows, invalid_rows = self.parse_csv_payload(raw_text)
        else:
            records, total_rows, invalid_rows = self.parse_json_payload(raw_text)

        return self._apply_records(
            records,
            source_name=os.path.basename(self.dataset_path),
            total_rows_read=total_rows,
            invalid_rows=invalid_rows,
        )

    def _load_tsv_file(self, path: str) -> dict[str, Any]:
        """Fast streaming loader for large TSV datasets (500K–1M+ words)."""
        start = time.perf_counter()
        entries: list[WordEntry] = []
        seen: dict[str, int] = {}
        total_rows = 0
        invalid_rows = 0
        duplicates_merged = 0

        with open(path, "r", encoding="utf-8") as f:
            header = f.readline()
            has_header = header.lower().startswith("word\t")
            if not has_header and header.strip():
                f.seek(0)

            for line in f:
                total_rows += 1
                parts = line.rstrip("\r\n").split("\t")
                if len(parts) < 2:
                    invalid_rows += 1
                    continue
                word = parts[0].strip().lower()
                if not word:
                    invalid_rows += 1
                    continue
                try:
                    pop = float(parts[1])
                    if pop < 0 or pop != pop:
                        raise ValueError
                    freq = int(parts[2]) if len(parts) >= 3 and parts[2] else max(1, int(pop // 100))
                    stype = parts[3].strip().lower() if len(parts) >= 4 and parts[3] else "corpus"
                except ValueError:
                    invalid_rows += 1
                    continue

                idx = seen.get(word)
                if idx is None:
                    seen[word] = len(entries)
                    entries.append(
                        WordEntry(
                            word=word,
                            popularity=pop,
                            frequency=max(1, freq),
                            score_type=stype if stype in {"corpus", "synthetic"} else "corpus",
                        )
                    )
                else:
                    duplicates_merged += 1
                    existing = entries[idx]
                    if pop > existing.popularity:
                        existing.popularity = pop
                        existing.score_type = stype
                    existing.frequency += max(1, freq)

        del seen
        return self._index_entries(
            entries=entries,
            source_name=os.path.basename(path),
            total_rows_read=total_rows,
            invalid_rows=invalid_rows,
            duplicates_merged=duplicates_merged,
            start_time=start,
        )

    @staticmethod
    def _parse_number(value: Any, field_name: str, allow_none: bool = False) -> float | None:
        if value is None or (isinstance(value, str) and value.strip() == ""):
            if allow_none:
                return None
            raise ValueError(f"Missing {field_name}")
        num = float(value)
        if num < 0 or num != num:
            raise ValueError(f"Invalid negative/NaN {field_name}")
        return num

    def parse_json_payload(self, text: str) -> tuple[list[dict[str, Any]], int, int]:
        """Parse and validate a JSON string containing word records."""
        try:
            payload = json.loads(text)
        except json.JSONDecodeError as exc:
            raise DatasetValidationError(f"Invalid JSON syntax: {exc.msg}") from exc

        if isinstance(payload, dict):
            if "words" in payload and isinstance(payload["words"], list):
                items = payload["words"]
            elif "data" in payload and isinstance(payload["data"], list):
                items = payload["data"]
            else:
                raise DatasetValidationError(
                    "JSON object must contain a 'words' or 'data' array of word objects."
                )
        elif isinstance(payload, list):
            items = payload
        else:
            raise DatasetValidationError("JSON payload must be an array of word objects.")

        if not items:
            raise DatasetValidationError("Uploaded JSON dataset is empty.")

        valid: list[dict[str, Any]] = []
        invalid_rows = 0
        for row in items:
            if not isinstance(row, dict):
                invalid_rows += 1
                continue
            raw_word = row.get("word")
            if not isinstance(raw_word, str) or not raw_word.strip():
                invalid_rows += 1
                continue
            try:
                pop = self._parse_number(row.get("popularity"), "popularity")
                freq_raw = self._parse_number(row.get("frequency"), "frequency", allow_none=True)
                freq = int(freq_raw) if freq_raw is not None else max(1, int(pop // 100))
            except (TypeError, ValueError):
                invalid_rows += 1
                continue

            stype = str(row.get("score_type") or "corpus").strip().lower()
            valid.append(
                {
                    "word": raw_word.strip().lower(),
                    "popularity": pop,
                    "frequency": max(1, freq),
                    "score_type": stype if stype in {"corpus", "synthetic"} else "corpus",
                }
            )

        if not valid:
            raise DatasetValidationError(
                "No valid records found. Each entry requires non-empty string 'word' and numeric 'popularity' >= 0."
            )
        return valid, len(items), invalid_rows

    def parse_csv_payload(self, text: str, delimiter: str = ",") -> tuple[list[dict[str, Any]], int, int]:
        """Parse and validate CSV/TSV text with 'word' and 'popularity' columns."""
        stripped = text.strip()
        if not stripped:
            raise DatasetValidationError("Uploaded CSV file is empty.")

        reader = csv.DictReader(io.StringIO(stripped), delimiter=delimiter)
        if not reader.fieldnames:
            raise DatasetValidationError("CSV file is missing a header row.")

        normalized_fields = {name.strip().lower(): name for name in reader.fieldnames if name}
        if "word" not in normalized_fields or "popularity" not in normalized_fields:
            raise DatasetValidationError(
                "CSV header must include 'word' and 'popularity' columns (optional: 'frequency')."
            )

        word_col = normalized_fields["word"]
        pop_col = normalized_fields["popularity"]
        freq_col = normalized_fields.get("frequency")
        type_col = normalized_fields.get("score_type")

        valid: list[dict[str, Any]] = []
        total_rows = 0
        invalid_rows = 0

        for row in reader:
            total_rows += 1
            raw_word = row.get(word_col)
            if not isinstance(raw_word, str) or not raw_word.strip():
                invalid_rows += 1
                continue
            try:
                pop = self._parse_number(row.get(pop_col), "popularity")
                freq_raw = (
                    self._parse_number(row.get(freq_col), "frequency", allow_none=True)
                    if freq_col
                    else None
                )
                freq = int(freq_raw) if freq_raw is not None else max(1, int(pop // 100))
            except (TypeError, ValueError):
                invalid_rows += 1
                continue

            stype = str(row.get(type_col) or "corpus").strip().lower() if type_col else "corpus"
            valid.append(
                {
                    "word": raw_word.strip().lower(),
                    "popularity": pop,
                    "frequency": max(1, freq),
                    "score_type": stype if stype in {"corpus", "synthetic"} else "corpus",
                }
            )

        if not valid:
            raise DatasetValidationError(
                "No valid rows found in CSV. Ensure 'word' is non-empty and 'popularity' is a non-negative number."
            )
        return valid, total_rows, invalid_rows

    def load_uploaded_content(self, content: str, filename: str) -> dict[str, Any]:
        """Validate and load a CSV, TSV, or JSON upload, then rebuild the Trie & sorted indexes."""
        lower_name = (filename or "").lower()
        if lower_name.endswith(".json"):
            records, total_rows, invalid_rows = self.parse_json_payload(content)
        elif lower_name.endswith(".tsv"):
            records, total_rows, invalid_rows = self.parse_csv_payload(content, delimiter="\t")
        elif lower_name.endswith(".csv"):
            records, total_rows, invalid_rows = self.parse_csv_payload(content, delimiter=",")
        else:
            if content.lstrip().startswith(("[", "{")):
                records, total_rows, invalid_rows = self.parse_json_payload(content)
            else:
                records, total_rows, invalid_rows = self.parse_csv_payload(content, delimiter=",")

        return self._apply_records(
            records,
            source_name=filename or "uploaded_dataset",
            total_rows_read=total_rows,
            invalid_rows=invalid_rows,
        )

    def _apply_records(
        self,
        records: list[dict[str, Any]],
        source_name: str,
        total_rows_read: int,
        invalid_rows: int,
    ) -> dict[str, Any]:
        """Deduplicate records and build Trie + sorted binary search structures."""
        start = time.perf_counter()
        deduped: dict[str, WordEntry] = {}
        duplicates_merged = 0

        for rec in records:
            word = Trie.normalize_text(rec.get("word"))
            if not word:
                continue
            pop = max(0.0, float(rec.get("popularity", 0)))
            freq = max(1, int(rec.get("frequency") or 1))
            stype = str(rec.get("score_type") or "corpus")

            existing = deduped.get(word)
            if existing is None:
                deduped[word] = WordEntry(
                    word=word,
                    popularity=pop,
                    frequency=freq,
                    score_type=stype,
                )
            else:
                duplicates_merged += 1
                if pop > existing.popularity:
                    existing.popularity = pop
                    existing.score_type = stype
                existing.frequency += freq

        entries = list(deduped.values())
        del deduped
        return self._index_entries(
            entries=entries,
            source_name=source_name,
            total_rows_read=total_rows_read,
            invalid_rows=invalid_rows,
            duplicates_merged=duplicates_merged,
            start_time=start,
        )

    def _index_entries(
        self,
        entries: list[WordEntry],
        source_name: str,
        total_rows_read: int,
        invalid_rows: int,
        duplicates_merged: int,
        start_time: float,
    ) -> dict[str, Any]:
        """Build Trie via bulk_load and sorted arrays for binary search."""
        self._subset_cache.clear()
        gc.collect()

        new_trie = Trie(top_k_size=self.top_k_size, duplicate_policy="max")
        new_trie.duplicates_merged = duplicates_merged
        new_trie.bulk_load(entries)

        sorted_entries = sorted(entries, key=lambda e: e.word)
        sorted_words = [e.word for e in sorted_entries]

        corpus_count = sum(1 for e in entries if e.score_type == "corpus")
        synthetic_count = len(entries) - corpus_count

        elapsed_ms = round((time.perf_counter() - start_time) * 1000.0, 2)

        self.entries = entries
        self.sorted_entries = sorted_entries
        self.sorted_words = sorted_words
        self.trie = new_trie
        self.source_name = source_name
        self.last_loaded_at = datetime.now(timezone.utc).isoformat()
        self.build_time_ms = elapsed_ms
        self.corpus_scored_words = corpus_count
        self.synthetic_scored_words = synthetic_count
        self.validation_summary = {
            "source_name": source_name,
            "total_rows_read": total_rows_read,
            "valid_rows": total_rows_read - invalid_rows,
            "invalid_rows_skipped": invalid_rows,
            "duplicates_merged": duplicates_merged,
            "unique_words": len(entries),
            "corpus_scored_words": corpus_count,
            "synthetic_scored_words": synthetic_count,
            "build_time_ms": elapsed_ms,
        }
        return self.get_stats()

    def rebuild_trie(self) -> dict[str, Any]:
        """Rebuild the Trie and sorted index from the currently loaded entries."""
        start = time.perf_counter()
        entries_copy = list(self.entries)
        return self._index_entries(
            entries=entries_copy,
            source_name=self.source_name,
            total_rows_read=len(entries_copy),
            invalid_rows=0,
            duplicates_merged=self.trie.duplicates_merged,
            start_time=start,
        )

    def get_benchmark_subset(
        self, requested_size: int | None
    ) -> tuple[list[WordEntry], list[WordEntry], list[str], Trie]:
        """
        Return (entries, sorted_entries, sorted_words, trie) for a given dataset size.
        Subsets are built and LRU-cached outside the benchmark timing loop so
        initialization time is never mixed with search execution time.
        """
        total = len(self.entries)
        if requested_size is None or requested_size >= total or requested_size <= 0:
            return self.entries, self.sorted_entries, self.sorted_words, self.trie

        size = max(1, int(requested_size))
        cached = self._subset_cache.get(size)
        if cached is not None:
            self._subset_cache.move_to_end(size)
            return cached

        sub_entries = self.entries[:size]
        sub_sorted_entries = sorted(sub_entries, key=lambda e: e.word)
        sub_sorted_words = [e.word for e in sub_sorted_entries]
        sub_trie = Trie(top_k_size=self.top_k_size)
        sub_trie.bulk_load(sub_entries)

        if len(self._subset_cache) >= self.MAX_CACHED_SUBSETS:
            self._subset_cache.popitem(last=False)
            gc.collect()

        bundle = (sub_entries, sub_sorted_entries, sub_sorted_words, sub_trie)
        self._subset_cache[size] = bundle
        return bundle

    def get_sample_entries(self, limit: int = 25, offset: int = 0, query: str = "") -> dict[str, Any]:
        """Return paginated sample entries, optionally filtered by prefix."""
        q = Trie.normalize_text(query)
        source = self.entries
        if q:
            filtered = [e for e in source if e.word.startswith(q)]
        else:
            filtered = source

        total = len(filtered)
        page = filtered[offset : offset + limit]
        return {
            "entries": [e.to_dict() for e in page],
            "total": total,
            "limit": limit,
            "offset": offset,
        }

    def get_stats(self) -> dict[str, Any]:
        """Return dataset and Trie structural statistics."""
        return {
            "total_words": len(self.entries),
            "trie_node_count": self.trie.node_count,
            "trie_max_depth": self.trie.max_depth,
            "top_k_size": self.top_k_size,
            "duplicates_merged": self.trie.duplicates_merged,
            "corpus_scored_words": self.corpus_scored_words,
            "synthetic_scored_words": self.synthetic_scored_words,
            "source_name": self.source_name,
            "last_loaded_at": self.last_loaded_at,
            "build_time_ms": self.build_time_ms,
            "validation_summary": self.validation_summary,
        }
