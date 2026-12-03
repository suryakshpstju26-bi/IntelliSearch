"""Flask REST API for IntelliSearch."""

from __future__ import annotations

import json
import os
import time
from typing import Any

from flask import Flask, jsonify, request
from flask_cors import CORS

from algorithms import binary_search, linear_search, trie_search_all, trie_search_topk
from benchmark import run_benchmark
from dataset_manager import DatasetManager, DatasetValidationError


def create_app(dataset_manager: DatasetManager | None = None) -> Flask:
    """Create and configure the Flask application."""
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 128 * 1024 * 1024  # 128 MB upload cap for 1M+ datasets

    raw_origins = os.environ.get("CORS_ORIGINS", "*").strip()
    if not raw_origins or raw_origins == "*":
        cors_origins: str | list[str] = "*"
    else:
        cors_origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]

    CORS(app, resources={r"/api/*": {"origins": cors_origins}})

    manager = dataset_manager if dataset_manager is not None else DatasetManager(top_k_size=10)
    telemetry: dict[str, Any] = {
        "searches_performed": 0,
        "total_response_time_ms": 0.0,
        "current_algorithm": "trie",
    }

    def _record_search(algo_name: str, elapsed_ms: float) -> None:
        telemetry["searches_performed"] += 1
        telemetry["total_response_time_ms"] += elapsed_ms
        telemetry["current_algorithm"] = algo_name

    @app.errorhandler(404)
    def handle_not_found(_err: Any):
        return jsonify({"error": "Endpoint not found."}), 404

    @app.errorhandler(413)
    def handle_too_large(_err: Any):
        return jsonify({"error": "Uploaded file exceeds 128 MB size limit."}), 413

    @app.get("/api/health")
    def health():
        return jsonify(
            {
                "status": "ok",
                "service": "IntelliSearch API",
                "total_words": len(manager.entries),
                "trie_ready": manager.trie.word_count == len(manager.entries),
            }
        )

    @app.get("/api/stats")
    def stats():
        count = telemetry["searches_performed"]
        avg_ms = (telemetry["total_response_time_ms"] / count) if count > 0 else 0.0
        payload = manager.get_stats()
        payload.update(
            {
                "searches_performed": count,
                "average_response_time_ms": round(avg_ms, 4),
                "current_algorithm": telemetry["current_algorithm"],
            }
        )
        return jsonify(payload)

    @app.get("/api/search")
    def search():
        raw_q = request.args.get("q", "")
        algo = request.args.get("algo", "trie").strip().lower()
        if algo not in {"trie", "trie_topk", "binary", "linear"}:
            return jsonify({"error": "Invalid 'algo'. Must be 'trie', 'binary', or 'linear'."}), 400

        try:
            limit = int(request.args.get("limit", 10))
        except ValueError:
            return jsonify({"error": "Query parameter 'limit' must be an integer."}), 400

        if limit < 1 or limit > 250:
            return jsonify({"error": "Query parameter 'limit' must be between 1 and 250."}), 400

        start = time.perf_counter()
        if algo in {"trie", "trie_topk"}:
            result = trie_search_topk(manager.trie, raw_q, limit=limit)
            algo_label = "trie"
        elif algo == "binary":
            result = binary_search(manager.sorted_entries, manager.sorted_words, raw_q, limit=limit)
            algo_label = "binary"
        else:
            result = linear_search(manager.entries, raw_q, limit=limit)
            algo_label = "linear"
        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 4)

        if result["query"]:
            _record_search(algo_label, elapsed_ms)

        return jsonify(
            {
                "query": result["query"],
                "suggestions": result["suggestions"],
                "total_matches": result["total_matches"],
                "algorithm": algo_label,
                "response_time_ms": elapsed_ms,
                "words_examined": result["words_examined"],
                "prefix_ops": result.get("prefix_ops", 0),
                "used_top_k_cache": result.get("used_top_k_cache", False),
                "work_saved_pct": result.get("work_saved_pct", 0.0),
            }
        )

    @app.get("/api/search/all")
    def search_all():
        raw_q = request.args.get("q", "")
        start = time.perf_counter()
        result = trie_search_all(manager.trie, raw_q)
        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 4)

        if result["query"]:
            _record_search("trie_all", elapsed_ms)

        return jsonify(
            {
                "query": result["query"],
                "suggestions": result["suggestions"],
                "total_matches": result["total_matches"],
                "algorithm": "trie_all",
                "response_time_ms": elapsed_ms,
                "words_examined": result["words_examined"],
                "prefix_ops": result["prefix_ops"],
                "nodes_visited": result["nodes_visited"],
                "work_saved_pct": result["work_saved_pct"],
            }
        )

    @app.get("/api/benchmark")
    def benchmark():
        raw_q = request.args.get("q", "").strip()
        if not raw_q:
            return jsonify({"error": "Query parameter 'q' is required and cannot be empty."}), 400

        size_param = request.args.get("size")
        try:
            requested_size = int(size_param) if size_param else None
        except ValueError:
            return jsonify({"error": "Query parameter 'size' must be an integer."}), 400

        try:
            iterations = int(request.args.get("iterations", 15))
        except ValueError:
            return jsonify({"error": "Query parameter 'iterations' must be an integer."}), 400

        if iterations < 1 or iterations > 100:
            return jsonify({"error": "Query parameter 'iterations' must be between 1 and 100."}), 400

        entries, sorted_entries, sorted_words, sub_trie = manager.get_benchmark_subset(
            requested_size
        )
        try:
            report = run_benchmark(
                entries=entries,
                sorted_entries=sorted_entries,
                sorted_words=sorted_words,
                trie=sub_trie,
                raw_prefix=raw_q,
                iterations=iterations,
                top_k_limit=manager.top_k_size,
            )
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400

        return jsonify(report)

    @app.get("/api/trie/visualize")
    def visualize():
        raw_q = request.args.get("q", "")
        payload = manager.trie.visualize_prefix(raw_q)
        return jsonify(payload)

    @app.post("/api/dataset/upload")
    def upload_dataset():
        filename = ""
        text_content = ""

        if "file" in request.files:
            uploaded = request.files["file"]
            filename = uploaded.filename or "dataset.csv"
            raw_bytes = uploaded.read()
            if not raw_bytes:
                return jsonify({"error": "Uploaded file is empty."}), 400
            try:
                text_content = raw_bytes.decode("utf-8-sig")
            except UnicodeDecodeError:
                return jsonify({"error": "File must be UTF-8 encoded text (CSV or JSON)."}), 400
        elif request.is_json:
            body = request.get_json(silent=True)
            if body is None:
                return jsonify({"error": "Invalid JSON request body."}), 400
            if isinstance(body, dict) and "content" in body:
                text_content = str(body["content"])
                filename = str(body.get("filename") or "uploaded.csv")
            else:
                text_content = json.dumps(body)
                filename = "uploaded.json"
        else:
            return jsonify(
                {"error": "Provide a multipart 'file' upload (.csv or .json) or JSON payload."}
            ), 400

        try:
            updated_stats = manager.load_uploaded_content(text_content, filename)
        except DatasetValidationError as exc:
            return jsonify({"error": str(exc)}), 400

        return jsonify(
            {
                "message": f"Loaded {updated_stats['total_words']} unique words from {filename} and rebuilt Trie.",
                "stats": updated_stats,
            }
        )

    @app.post("/api/dataset/rebuild")
    def rebuild_dataset():
        body = request.get_json(silent=True) or {}
        if body.get("reset_default"):
            updated_stats = manager.load_default_dataset()
            msg = "Restored default dataset and rebuilt Trie."
        else:
            updated_stats = manager.rebuild_trie()
            msg = "Rebuilt Trie and sorted search index from active dataset."

        return jsonify({"message": msg, "stats": updated_stats})

    @app.get("/api/dataset/sample")
    def dataset_sample():
        try:
            limit = max(1, min(100, int(request.args.get("limit", 25))))
            offset = max(0, int(request.args.get("offset", 0)))
        except ValueError:
            return jsonify({"error": "'limit' and 'offset' must be integers."}), 400
        raw_q = request.args.get("q", "")
        return jsonify(manager.get_sample_entries(limit=limit, offset=offset, query=raw_q))

    return app


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    flask_app = create_app()
    flask_app.run(host="0.0.0.0", port=port, debug=False)
