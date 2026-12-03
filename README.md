# IntelliSearch — Smart Autocomplete & Intelligent Search Suggestion Engine

**Tagline:** *Smarter Search. Faster Suggestions.*

IntelliSearch is a full-stack DSA + web application demonstrating how a memory-optimized **Trie (Prefix Tree)** with **per-node Top-K caching** achieves sub-millisecond autocomplete suggestions across 816,000+ unique English words, compared side-by-side against **Binary Search** and **Linear Search**.

---

## Key Features

- **Real-Time Autocomplete Search:** Debounced live search, prefix highlighting, corpus vs synthetic score labels, configurable suggestion limits (`5`, `10`, `20`, `50`, `All`), keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`), clear button, and algorithm switcher.
- **Memory-Optimized Python Trie with Top-K Caching:** Built from scratch (`backend/trie.py`) using `__slots__` nodes, lazy leaf child dicts, compact integer `word_id` references, `bulk_load`, case-insensitive normalization, duplicate merging, and per-node cached Top-K lists (default `K = 10`).
- **Algorithm Comparison & Live Benchmarking:** Independent implementations of Linear Search, Binary Search (sorted array bounds), Trie (All Matches), and Trie (Top-K Cached) measured via `time.perf_counter()` across `10K`, `50K`, `100K`, `250K`, `500K`, and `1M` / full-corpus tiers.
- **Interactive Trie Visualizer:** Shared prefix funnel, step-by-step traversal explanation, bounded neighborhood SVG tree for large datasets, node `top_k` cache inspector, plus a character-by-character Insertion Sandbox.
- **Dataset Management:** Bundled 816,630-word public English corpus (`backend/data/default_dataset.tsv` combining Norvig Google Web Corpus, OpenSubtitles FrequencyWords, and DWYL English dictionary), CSV/TSV/JSON upload with schema validation, paginated sample browser, and one-click Trie rebuild / restore.

---

## Project Architecture

```text
intellisearch/
├── backend/
│   ├── app.py                  # Flask REST API & telemetry
│   ├── trie.py                 # Custom Trie + per-node Top-K cache
│   ├── algorithms.py           # Linear, Binary, and Trie search wrappers
│   ├── benchmark.py            # Real-time perf_counter() benchmarking
│   ├── dataset_manager.py      # 55k dataset generator, CSV/JSON validator & indexer
│   ├── requirements.txt
│   ├── data/
│   │   ├── default_dataset.json
│   │   ├── sample_upload.csv
│   │   └── sample_upload.json
│   └── tests/
│       ├── conftest.py
│       ├── test_trie.py
│       ├── test_algorithms_benchmark.py
│       └── test_api.py
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js          # Vite dev server + /api proxy to Flask
│   └── src/
│       ├── App.jsx
│       ├── main.jsx
│       ├── components/
│       │   ├── Navbar.jsx
│       │   └── TrieTreeSvg.jsx
│       ├── pages/
│       │   ├── HomePage.jsx
│       │   ├── VisualizerPage.jsx
│       │   ├── BenchmarkPage.jsx
│       │   ├── DatasetPage.jsx
│       │   └── AboutPage.jsx
│       ├── services/
│       │   └── api.js
│       └── styles/
│           └── global.css
└── README.md
```

---

## Setup & Execution

### 1. Backend (Flask + Python)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

The Flask API runs on `http://127.0.0.1:5000`. On first launch, it automatically loads (or generates) the 55,000-word dataset in `backend/data/default_dataset.json`.

### 2. Frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

The React app runs on `http://localhost:5173` and proxies `/api/*` requests to `http://127.0.0.1:5000`.

---

## REST API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check and indexed word count |
| `GET` | `/api/stats` | Dataset, Trie node/depth stats, search count, avg response time |
| `GET` | `/api/search?q=app&limit=10&algo=trie` | Autocomplete suggestions (`algo`: `trie`, `binary`, `linear`) |
| `GET` | `/api/search/all?q=app` | Retrieve and rank all matching words in the prefix subtree |
| `GET` | `/api/benchmark?q=app&size=55000&iterations=15` | Real `perf_counter()` comparison across all algorithms |
| `GET` | `/api/trie/visualize?q=app` | Step-by-step prefix traversal and neighborhood tree JSON |
| `POST` | `/api/dataset/upload` | Upload & validate `.csv` or `.json` dataset, rebuild Trie |
| `POST` | `/api/dataset/rebuild` | Rebuild Trie (`{"reset_default": true}` restores 55k dataset) |
| `GET` | `/api/dataset/sample?limit=25&offset=0&q=` | Paginated sample entries |

---

## Testing & TestTrack Plan

### Running Automated Tests (`pytest`)

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

### Test Plan Coverage

1. **Trie Insertion & Containment:** Character-by-character insertion, exact word vs intermediate prefix detection.
2. **Prefix Searching & Edge Cases:** Multi-word matches, single-word matches, 1-character prefixes, no-match prefixes, empty/whitespace/invalid input, case-insensitive normalization.
3. **Popularity Ranking & Top-K Cache:** Descending popularity order, cached `O(L)` retrieval for `limit <= K`, heap fallback for `limit > K`, exact parity with full subtree scan.
4. **Duplicate Word Handling:** Merging duplicates under `max`, `sum`, and `overwrite` policies without corrupting `word_count` or `top_k`.
5. **Large Dataset & Benchmarking:** Loading >= 50,000 words, verifying identical ranked outputs across Linear, Binary, and Trie search, validating `Work Saved (%) = ((Total - Examined) / Total) * 100`.
6. **Dataset Upload Validation & API Integration:** Valid CSV/JSON uploads, rejecting malformed headers/JSON/negative scores, HTTP status codes (200/400/404), Trie rebuild verification.

### TestTrack Integration Setup

TestTrack is not connected in this local workspace. To link this test plan with an external TestTrack / Helix ALM instance:
1. Export or map the automated test cases in `backend/tests/` (`test_trie.py`, `test_algorithms_benchmark.py`, `test_api.py`) to TestTrack test case IDs.
2. Run `pytest --junitxml=reports/junit.xml` in CI to produce standard JUnit test execution results.
3. Configure your CI pipeline or TestTrack REST/SOAP importer to upload `reports/junit.xml` and attach build benchmark summaries to your TestTrack test run.
# IntelliSearch
