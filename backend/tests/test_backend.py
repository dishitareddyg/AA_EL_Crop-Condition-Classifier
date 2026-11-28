"""Integration tests against the REAL model (no mocks). Images are synthetic because no leaf
dataset ships with the package, so these verify the pipeline, not agronomic accuracy."""
import io
import json
import os
import time
import zipfile
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

os.environ["AGRI_DATA_DIR"] = str(Path(__file__).parent / "_data")
os.environ["AGRI_CORS_ORIGINS"] = "http://localhost:3000"

from app.evaluation import build_template_csv, fpr_at_tpr, ood_metrics, parse_ground_truth  # noqa: E402
from app.main import app  # noqa: E402
from app.zip_utils import is_unsafe_path  # noqa: E402

MODEL_DIR = Path(__file__).resolve().parents[2] / "model"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def png_bytes(seed=0, size=(300, 200), fmt="PNG"):
    rng = np.random.default_rng(seed)
    arr = rng.integers(0, 255, (size[1], size[0], 3), dtype=np.uint8)
    arr[:, :, 1] = np.clip(arr[:, :, 1] + 60, 0, 255)  # greenish
    b = io.BytesIO()
    Image.fromarray(arr).save(b, fmt)
    return b.getvalue()


def make_zip(entries: dict[str, bytes]) -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        for k, v in entries.items():
            z.writestr(k, v)
    return b.getvalue()


def wait(client, job_id, timeout=120):
    t = time.time()
    while time.time() - t < timeout:
        j = client.get(f"/api/jobs/{job_id}").json()
        if j["status"] not in ("queued", "running"):
            return j
        time.sleep(0.2)
    raise TimeoutError


# ------------------------------------------------------------------ basics / parity
def test_health_and_model(client):
    assert client.get("/api/health").json()["model_loaded"] is True
    info = client.get("/api/model").json()
    assert len(info["species_classes"]) == 11 and len(info["condition_classes"]) == 31
    assert info["condition_prototype_count"] == 19
    assert sum(c["has_prototype"] for c in info["condition_classes"]) == 19


def test_single_prediction_matches_inference_py_exactly(client):
    import importlib.util
    spec = importlib.util.spec_from_file_location("inf", MODEL_DIR / "inference.py")
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    direct = mod.CropConditionPredictor(str(MODEL_DIR), device="cpu")
    data = png_bytes(1)
    expected = direct.predict(Image.open(io.BytesIO(data)))
    r = client.post("/api/predict", files={"file": ("a.png", data, "image/png")})
    assert r.status_code == 200, r.text
    assert r.json()["result"]["raw"] == expected  # identical dict, not "close"
    assert r.json()["result"]["overall_status"] == expected["status"]


def test_single_invalid_and_oversize(client):
    r = client.post("/api/predict", files={"file": ("x.png", b"not an image", "image/png")})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_image"
    gif = io.BytesIO(); Image.new("RGB", (10, 10)).save(gif, "GIF")
    r = client.post("/api/predict", files={"file": ("x.gif", gif.getvalue(), "image/gif")})
    assert r.status_code == 400


# ------------------------------------------------------------------ zip handling
def test_zip_nested_ignores_and_corrupt(client):
    jpg = io.BytesIO(); Image.new("RGB", (64, 64), "green").save(jpg, "JPEG")
    z = make_zip({"a/b/c/leaf1.png": png_bytes(2), "top.jpg": jpg.getvalue(), "d/leaf2.webp": png_bytes(3, fmt="WEBP"),
                  "__MACOSX/a/._leaf1.png": b"junk", ".hidden/x.png": png_bytes(4), "readme.txt": b"hi",
                  "anim.gif": b"GIF89a", "bad/corrupt.png": b"\x89PNG not really"})
    r = client.post("/api/batch/inspect", files={"file": ("ds.zip", z, "application/zip")})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["valid_images"] == 3 and j["invalid_images"] == 1
    assert j["ignored"] == {"non_image": 1, "hidden_or_system": 2, "unsupported_image_format": 1}


def test_zip_invalid_and_traversal(client):
    r = client.post("/api/batch/inspect", files={"file": ("x.zip", b"this is not a zip", "application/zip")})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_zip"
    r = client.post("/api/batch/inspect", files={"file": ("x.zip", make_zip({"../../evil.png": png_bytes()}), "application/zip")})
    assert r.status_code == 400 and r.json()["error"]["code"] == "unsafe_path"
    assert is_unsafe_path("/etc/passwd") and is_unsafe_path("a/../../b") and is_unsafe_path("C:\\x.png")
    assert not is_unsafe_path("a/b.png")


def test_zip_limits(client, monkeypatch):
    from app.config import get_settings
    s = get_settings()
    monkeypatch.setattr(s, "max_images_per_batch", 2)
    z = make_zip({f"{i}.png": png_bytes(i, (32, 32)) for i in range(4)})
    r = client.post("/api/batch/inspect", files={"file": ("x.zip", z, "application/zip")})
    assert r.status_code == 413 and r.json()["error"]["code"] == "too_many_images"
    monkeypatch.setattr(s, "max_images_per_batch", 5000)
    monkeypatch.setattr(s, "max_image_pixels", 1000)
    r = client.post("/api/batch/inspect", files={"file": ("x.zip", make_zip({"big.png": png_bytes(1, (100, 100))}), "application/zip")})
    assert r.json()["valid_images"] == 0 and "pixel limit" in r.json()["invalid_samples"][0]["reason"]


# ------------------------------------------------------------------ batch + evaluation end-to-end
def test_batch_end_to_end_with_ground_truth(client):
    info = client.get("/api/model").json()
    sp = info["species_classes"][0]
    cond = next(c["joint_label"] for c in info["condition_classes"] if c["crop"] == sp)
    entries = {f"set/img{i}.png": png_bytes(i, (80, 80)) for i in range(6)}
    entries["set/broken.png"] = b"garbage"
    z = make_zip(entries)
    insp = client.post("/api/batch/inspect", files={"file": ("ds.zip", z, "application/zip")}).json()
    assert insp["valid_images"] == 6
    csv_ok = (f"image_path,species_label,condition_label,ood_type\n"
              f"set/img0.png,{sp},{cond},known\nset/img1.png,{sp},{cond},known\nimg2.png,{sp},,unknown_condition\n"
              f"set/img3.png,,,unknown_species\nset/img4.png,,,unknown_species\nset/img5.png,,,ambiguous\n")
    v = client.post("/api/evaluation/validate", data={"upload_id": insp["upload_id"]},
                    files={"ground_truth": ("gt.csv", csv_ok, "text/csv")}).json()
    assert v["valid"], v["errors"]
    job = client.post("/api/batch/jobs", data={"upload_id": insp["upload_id"], "name": "t"},
                      files={"ground_truth": ("gt.csv", csv_ok, "text/csv")}).json()
    done = wait(client, job["id"])
    assert done["status"] == "completed" and done["processed"] == 6 and done["failed"] == 0
    res = client.get(f"/api/jobs/{job['id']}/results?page_size=3&sort=species_ood_score&order=desc").json()
    assert res["total_filtered"] == 6 and len(res["items"]) == 3 and "raw" not in res["items"][0]
    scores = [r["species_ood_score"] for r in client.get(f"/api/jobs/{job['id']}/results?page_size=50&sort=species_ood_score&order=desc").json()["items"]]
    assert scores == sorted(scores, reverse=True)
    assert client.get(f"/api/jobs/{job['id']}/thumbnail/0").headers["content-type"] == "image/jpeg"
    m = client.get(f"/api/jobs/{job['id']}/metrics").json()["metrics"]
    assert m["scope"]["by_ood_type"]["ambiguous"] == 1
    so = m["species_ood"]
    assert so["available"] and so["n_unknown"] == 2 and so["n_known"] == 3
    # recompute AUROC independently by pairwise counting from the exported raw scores
    rows = client.get(f"/api/jobs/{job['id']}/export/results.json").json()["results"]
    known = [r["species_ood_score"] for r in rows if r["ground_truth"]["ood_type"] in ("known", "unknown_condition")]
    unk = [r["species_ood_score"] for r in rows if r["ground_truth"]["ood_type"] == "unknown_species"]
    auc = np.mean([(u > k) + 0.5 * (u == k) for u in unk for k in known])
    assert so["auroc"] == pytest.approx(auc)
    for kind in ("results.csv", "results.json", "metrics.json", "report.pdf", "report.json"):
        r = client.get(f"/api/jobs/{job['id']}/export/{kind}")
        assert r.status_code == 200 and len(r.content) > 50, kind
    assert client.get(f"/api/jobs/{job['id']}/export/report.pdf").content[:4] == b"%PDF"
    assert client.get("/api/stats").json()["total_images"] >= 6


def test_batch_handles_failed_images_and_summary(client):
    img = png_bytes(9, (64, 64))
    # header valid but truncated data -> passes inspect (header-only), fails at processing
    trunc = img[: len(img) // 2]
    z = make_zip({"ok.png": img, "trunc.png": trunc})
    insp = client.post("/api/batch/inspect", files={"file": ("d.zip", z, "application/zip")}).json()
    job = client.post("/api/batch/jobs", data={"upload_id": insp["upload_id"]}).json()
    done = wait(client, job["id"])
    assert done["status"] == "completed" and done["processed"] == 2
    s = client.get(f"/api/jobs/{job['id']}/summary").json()["statistics"]
    assert s["total_images"] == 2 and s["processed_ok"] + s["failed"] == 2
    # staged upload is deleted after the job
    assert client.post("/api/batch/jobs", data={"upload_id": insp["upload_id"]}).status_code == 404


def test_bad_ground_truth_csv(client):
    insp = client.post("/api/batch/inspect", files={"file": ("d.zip", make_zip({"a.png": png_bytes(1, (40, 40)), "x/a.png": png_bytes(2, (40, 40))}), "application/zip")}).json()
    info = client.get("/api/model").json()
    bad = ("image_path,species_label,condition_label,ood_type\n"
           "x/a.png,Aple,,known\n"                       # unknown species typo
           "a.png,Apple,Tomato|||healthy,known\n"        # inconsistent crop/condition
           "missing.png,Apple,Apple|||healthy,known\n"   # not in archive
           "x/a.png,,,\n")                               # duplicate + blank ood_type
    v = client.post("/api/evaluation/validate", data={"upload_id": insp["upload_id"]}, files={"ground_truth": ("g.csv", bad, "text/csv")}).json()
    assert not v["valid"]
    msgs = " | ".join(e["message"] for e in v["errors"])
    assert "Unknown species 'Aple'" in msgs and "Did you mean: Apple" in msgs
    assert "Inconsistent labels" in msgs and "not found in the uploaded archive" in msgs
    r = client.post("/api/batch/jobs", data={"upload_id": insp["upload_id"]}, files={"ground_truth": ("g.csv", bad, "text/csv")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_ground_truth"
    r = client.post("/api/evaluation/validate", data={"upload_id": insp["upload_id"]}, files={"ground_truth": ("g.csv", "a,b\n1,2\n", "text/csv")}).json()
    assert "Missing required column" in r["errors"][0]["message"]


# ------------------------------------------------------------------ pure metric checks
def test_ood_metric_math_and_direction():
    scores = [0.1, 0.2, 0.4, 0.35, 0.8, 0.9]
    unknown = [0, 0, 0, 1, 1, 1]
    m = ood_metrics(scores, unknown, [s > 0.5 for s in scores], 0.5, "k", "u")
    assert m["auroc"] == pytest.approx(8 / 9)  # 8 of 9 (unknown,known) pairs ordered correctly
    assert m["unknown_rejection_rate"] == pytest.approx(2 / 3) and m["known_rejection_rate"] == 0
    # higher score = more OOD: inverting scores must flip AUROC
    inv = ood_metrics([-s for s in scores], unknown, [False] * 6, 0, "k", "u")
    assert inv["auroc"] == pytest.approx(1 / 9)
    # FPR@TPR95: need all 3 unknowns -> threshold 0.35 -> known 0.4 is above it => FPR 1/3
    assert fpr_at_tpr(np.array(unknown), np.array(scores), 0.95) == pytest.approx(1 / 3)
    one = ood_metrics([0.1, 0.2], [0, 0], [False, False], 0.5, "known-condition", "unknown-condition")
    assert not one["available"] and "No unknown-condition" in one["notes"][0]


def test_template_uses_real_mappings():
    m = json.loads((MODEL_DIR / "class_mappings.json").read_text())
    sp, cond = list(m["species_to_idx"]), list(m["condition_to_idx"])
    csv_text = build_template_csv(sp, cond)
    rep = parse_ground_truth(csv_text.encode(), ["folder/leaf_001.jpg", "folder/leaf_002.jpg", "folder/leaf_003.jpg", "folder/leaf_004.jpg"], sp, cond)
    assert rep["valid"], rep["errors"]
