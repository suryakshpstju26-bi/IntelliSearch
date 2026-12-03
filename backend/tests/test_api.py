"""Integration tests for IntelliSearch Flask REST API endpoints."""

import io
import json
import pytest

from app import create_app
from dataset_manager import DatasetManager


@pytest.fixture()
def client(tmp_path):
    seed_file = tmp_path / "seed.json"
    seed_records = [
        {"word": "apple", "popularity": 95000, "frequency": 950},
        {"word": "application", "popularity": 80000, "frequency": 800},
        {"word": "apply", "popularity": 65000, "frequency": 650},
        {"word": "app", "popularity": 92000, "frequency": 920},
        {"word": "banana", "popularity": 90000, "frequency": 900},
        {"word": "band", "popularity": 42000, "frequency": 420},
    ]
    seed_file.write_text(json.dumps(seed_records), encoding="utf-8")
    manager = DatasetManager(top_k_size=10, dataset_path=str(seed_file))
    flask_app = create_app(dataset_manager=manager)
    flask_app.config["TESTING"] = True
    return flask_app.test_client()


def test_health_and_stats(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.get_json()["status"] == "ok"
    assert health.get_json()["total_words"] == 6

    stats = client.get("/api/stats")
    assert stats.status_code == 200
    data = stats.get_json()
    assert data["total_words"] == 6
    assert data["searches_performed"] == 0


def test_search_and_search_all(client):
    res = client.get("/api/search?q=app&limit=3")
    assert res.status_code == 200
    payload = res.get_json()
    assert payload["query"] == "app"
    assert payload["algorithm"] == "trie"
    assert payload["total_matches"] == 4
    assert [s["word"] for s in payload["suggestions"]] == ["apple", "app", "application"]

    all_res = client.get("/api/search/all?q=app")
    assert all_res.status_code == 200
    all_payload = all_res.get_json()
    assert len(all_payload["suggestions"]) == 4

    # Empty query handled cleanly
    empty_res = client.get("/api/search?q=")
    assert empty_res.status_code == 200
    assert empty_res.get_json()["suggestions"] == []

    # Invalid algo returns 400
    bad_algo = client.get("/api/search?q=app&algo=unknown")
    assert bad_algo.status_code == 400


def test_benchmark_endpoint(client):
    res = client.get("/api/benchmark?q=app&iterations=3")
    assert res.status_code == 200
    data = res.get_json()
    assert data["query"] == "app"
    assert len(data["algorithms"]) == 4

    missing = client.get("/api/benchmark?q=")
    assert missing.status_code == 400


def test_visualize_endpoint(client):
    res = client.get("/api/trie/visualize?q=app")
    assert res.status_code == 200
    data = res.get_json()
    assert data["found"] is True
    assert len(data["steps"]) == 4
    assert data["total_matches"] == 4


def test_dataset_upload_and_rebuild_endpoints(client):
    csv_bytes = b"word,popularity\ncat,500\ncar,800\ncard,600\n"
    upload_res = client.post(
        "/api/dataset/upload",
        data={"file": (io.BytesIO(csv_bytes), "custom.csv")},
        content_type="multipart/form-data",
    )
    assert upload_res.status_code == 200
    assert upload_res.get_json()["stats"]["total_words"] == 3

    search_res = client.get("/api/search?q=ca")
    assert [s["word"] for s in search_res.get_json()["suggestions"]] == ["car", "card", "cat"]

    rebuild_res = client.post("/api/dataset/rebuild", json={})
    assert rebuild_res.status_code == 200
    assert rebuild_res.get_json()["stats"]["total_words"] == 3

    bad_upload = client.post(
        "/api/dataset/upload",
        data={"file": (io.BytesIO(b"bad,header\n1,2\n"), "bad.csv")},
        content_type="multipart/form-data",
    )
    assert bad_upload.status_code == 400
