"""Job store: JSON files on disk + in-memory progress. No database.

Layout:  data/jobs/<id>/{job.json, results.json, metrics.json, thumbs/<n>.jpg}
         data/staging/<upload_id>/{archive.zip, inspect.json}   (deleted when a job finishes)
Uploaded originals are never kept: the ZIP is deleted after processing and only small JPEG
thumbnails (for the results viewer) remain until the retention window expires.
"""
from __future__ import annotations

import io
import json
import logging
import shutil
import threading
import time
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from PIL import Image

from .config import Settings
from .errors import ApiError
from .evaluation import compute_evaluation
from .predictor import PredictorService, record_from_raw
from .zip_utils import check_image_header, read_member

log = logging.getLogger("agrivision.jobs")
ACTIVE = ("queued", "running")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def make_thumbnail(img: Image.Image, px: int) -> bytes:
    t = img.convert("RGB")
    t.thumbnail((px, px))
    buf = io.BytesIO()
    t.save(buf, "JPEG", quality=80)
    return buf.getvalue()


class JobStore:
    def __init__(self, settings: Settings, service: PredictorService):
        self.s = settings
        self.svc = service
        self.root = Path(settings.data_dir)
        self.jobs_dir = self.root / "jobs"
        self.staging_dir = self.root / "staging"
        self.jobs_dir.mkdir(parents=True, exist_ok=True)
        self.staging_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.meta: dict[str, dict] = {}
        self.live: dict[str, list[dict]] = {}  # results of jobs currently running
        self._cache: dict[str, tuple[float, list[dict]]] = {}
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="batch")
        self._load()

    # ------------------------------------------------------------ persistence
    def _load(self):
        for p in self.jobs_dir.glob("*/job.json"):
            try:
                m = json.loads(p.read_text())
            except Exception:  # noqa: BLE001
                continue
            if m.get("status") in ACTIVE:
                m["status"] = "failed"
                m["error"] = "Interrupted by a server restart."
                m["finished_at"] = now_iso()
                self._write_meta(m)
            self.meta[m["id"]] = m

    def _write_meta(self, m: dict):
        d = self.jobs_dir / m["id"]
        d.mkdir(parents=True, exist_ok=True)
        tmp = d / "job.json.tmp"
        tmp.write_text(json.dumps(m))
        tmp.replace(d / "job.json")

    def _write_json(self, job_id: str, name: str, obj: Any):
        d = self.jobs_dir / job_id
        tmp = d / (name + ".tmp")
        tmp.write_text(json.dumps(obj))
        tmp.replace(d / name)

    def thumb_path(self, job_id: str, index: int) -> Path:
        return self.jobs_dir / job_id / "thumbs" / f"{index}.jpg"

    # ------------------------------------------------------------ accessors
    def get(self, job_id: str) -> dict:
        m = self.meta.get(job_id)
        if not m:
            raise ApiError(404, "job_not_found", f"No analysis with id '{job_id}'. It may have expired.")
        return m

    def list(self) -> list[dict]:
        return sorted(self.meta.values(), key=lambda m: m["created_at"], reverse=True)

    def results(self, job_id: str) -> list[dict]:
        self.get(job_id)
        with self._lock:
            if job_id in self.live:
                return list(self.live[job_id])
        p = self.jobs_dir / job_id / "results.json"
        if not p.exists():
            return []
        mtime = p.stat().st_mtime
        c = self._cache.get(job_id)
        if c and c[0] == mtime:
            return c[1]
        data = json.loads(p.read_text())
        self._cache[job_id] = (mtime, data)
        if len(self._cache) > 6:
            self._cache.pop(next(iter(self._cache)))
        return data

    def metrics(self, job_id: str) -> dict | None:
        self.get(job_id)
        p = self.jobs_dir / job_id / "metrics.json"
        return json.loads(p.read_text()) if p.exists() else None

    def active_count(self) -> int:
        return sum(1 for m in self.meta.values() if m["status"] in ACTIVE)

    # ------------------------------------------------------------ staging
    def stage_dir(self, upload_id: str) -> Path:
        if not upload_id.isalnum():
            raise ApiError(400, "bad_upload_id", "Invalid upload id.")
        d = self.staging_dir / upload_id
        if not d.exists():
            raise ApiError(404, "upload_not_found", "Staged upload not found or expired. Please upload the ZIP again.")
        return d

    def new_stage(self) -> tuple[str, Path]:
        uid = new_id()
        d = self.staging_dir / uid
        d.mkdir(parents=True)
        return uid, d

    # ------------------------------------------------------------ single image
    def record_single(self, filename: str, img: Image.Image, raw: dict, ms: float, width: int, height: int,
                      size_bytes: int) -> tuple[dict, dict]:
        job_id = new_id()
        rec = {"index": 0, "path": filename, "filename": filename, "status": "ok", "error": None,
               "width": width, "height": height, "size_bytes": size_bytes, "thumb": True,
               **record_from_raw(raw, ms)}
        m = self._base_meta(job_id, "single", filename, 1)
        self._apply_counts(m, [rec])
        m.update(status="completed", processed=1, started_at=m["created_at"], finished_at=now_iso(),
                 evaluation_status="not_requested")
        d = self.jobs_dir / job_id / "thumbs"
        d.mkdir(parents=True, exist_ok=True)
        (d / "0.jpg").write_bytes(make_thumbnail(img, self.s.thumbnail_px * 2))
        self._write_json(job_id, "results.json", [rec])
        self._write_meta(m)
        self.meta[job_id] = m
        return m, rec

    # ------------------------------------------------------------ batch
    def _base_meta(self, job_id: str, type_: str, name: str, total: int) -> dict:
        return {"id": job_id, "type": type_, "name": name, "created_at": now_iso(), "started_at": None,
                "finished_at": None, "status": "queued", "total": total, "processed": 0, "succeeded": 0,
                "failed": 0, "accepted": 0, "rejected": 0, "species_ood": 0, "condition_ood": 0,
                "has_ground_truth": False, "evaluation_status": "not_requested", "error": None,
                "cancel_requested": False}

    @staticmethod
    def _apply_counts(m: dict, results: list[dict]):
        ok = [r for r in results if r["status"] == "ok"]
        m["succeeded"] = len(ok)
        m["failed"] = len(results) - len(ok)
        m["accepted"] = sum(1 for r in ok if r["overall_status"] == "prediction_available")
        m["rejected"] = len(ok) - m["accepted"]
        m["species_ood"] = sum(1 for r in ok if r["species_rejected"])
        m["condition_ood"] = sum(1 for r in ok if r["condition_rejected"])

    def create_batch(self, upload_id: str, name: str, gt: dict[str, dict] | None) -> dict:
        if self.active_count() >= self.s.max_active_jobs:
            raise ApiError(429, "too_many_jobs", "Too many analyses are queued or running. Try again shortly.")
        stage = self.stage_dir(upload_id)
        insp = json.loads((stage / "inspect.json").read_text())
        images = insp["images"]
        if not images:
            raise ApiError(400, "no_images", "The archive contains no valid images to analyse.")
        job_id = new_id()
        m = self._base_meta(job_id, "batch", name, len(images))
        m["has_ground_truth"] = bool(gt)
        m["evaluation_status"] = "pending" if gt else "not_requested"
        m["invalid_at_inspection"] = len(insp.get("invalid_images", []))
        m["estimated_seconds"] = round(len(images) * self.svc.avg_ms / 1000.0, 1)
        (self.jobs_dir / job_id / "thumbs").mkdir(parents=True, exist_ok=True)
        with self._lock:
            self.meta[job_id] = m
            self.live[job_id] = []
        self._write_meta(m)
        if gt:
            self._write_json(job_id, "ground_truth.json", gt)
        self._pool.submit(self._run, job_id, stage, images, gt or {})
        return m

    def cancel(self, job_id: str) -> dict:
        m = self.get(job_id)
        if m["status"] not in ACTIVE:
            raise ApiError(409, "not_cancellable", f"Analysis is already {m['status']}.")
        m["cancel_requested"] = True
        return m

    def delete(self, job_id: str):
        m = self.get(job_id)
        if m["status"] in ACTIVE:
            raise ApiError(409, "job_active", "Cancel the running analysis before deleting it.")
        shutil.rmtree(self.jobs_dir / job_id, ignore_errors=True)
        self.meta.pop(job_id, None)
        self._cache.pop(job_id, None)

    def _fail_record(self, i: int, path: str, reason: str) -> dict:
        return {"index": i, "path": path, "filename": path.rsplit("/", 1)[-1], "status": "failed",
                "error": reason, "thumb": False, "width": None, "height": None, "size_bytes": None,
                "species_prediction": None, "species_confidence": None, "species_ood_score": None,
                "species_rejected": None, "species_decision": None, "condition_prediction": None,
                "condition_confidence": None, "condition_ood_score": None, "condition_rejected": None,
                "condition_decision": None, "crop_consistent": None, "overall_status": "failed",
                "processing_ms": None, "raw": None}

    def _run(self, job_id: str, stage: Path, images: list[dict], gt: dict[str, dict]):
        m = self.meta[job_id]
        m.update(status="running", started_at=now_iso())
        self._write_meta(m)
        max_img = int(self.s.max_image_mb * 1024 * 1024)
        gt_by_index: dict[int, dict] = {}
        log.info("job %s started: %d images", job_id, len(images))
        try:
            with zipfile.ZipFile(stage / "archive.zip") as zf:
                infos = {i.filename: i for i in zf.infolist()}
                for i, meta in enumerate(images):
                    if m.get("cancel_requested"):
                        break
                    path = meta["path"]
                    try:
                        data = read_member(zf, infos[meta["zip_name"]], max_img)
                        w, h = check_image_header(data, self.s)
                        with Image.open(io.BytesIO(data)) as im:
                            im.load()  # surfaces truncated/corrupt data
                            raw, ms = self.svc.predict(im)
                            rec = {"index": i, "path": path, "filename": path.rsplit("/", 1)[-1], "status": "ok",
                                   "error": None, "width": w, "height": h, "size_bytes": len(data), "thumb": True,
                                   **record_from_raw(raw, ms)}
                            self.thumb_path(job_id, i).write_bytes(make_thumbnail(im, self.s.thumbnail_px))
                    except Exception as exc:  # noqa: BLE001 - one bad image must not stop the batch
                        rec = self._fail_record(i, path, f"{type(exc).__name__}: {exc}"[:300])
                    if path in gt:
                        rec["ground_truth"] = gt[path]
                        gt_by_index[i] = gt[path]
                    with self._lock:
                        self.live[job_id].append(rec)
                        m["processed"] = len(self.live[job_id])
                        self._apply_counts(m, self.live[job_id])
                    if m["processed"] % 50 == 0:
                        self._write_meta(m)
            with self._lock:
                results = list(self.live[job_id])
            m["status"] = "cancelled" if m.get("cancel_requested") else "completed"
            self._write_json(job_id, "results.json", results)
            if gt:
                try:
                    metrics = compute_evaluation(
                        results, gt_by_index, self.svc.species_labels, self.svc.condition_labels,
                        self.svc.predictor.species_threshold, self.svc.predictor.condition_threshold)
                    self._write_json(job_id, "metrics.json", metrics)
                    m["evaluation_status"] = "computed"
                except Exception as exc:  # noqa: BLE001
                    log.exception("evaluation failed")
                    m["evaluation_status"] = "failed"
                    m["error"] = f"Evaluation failed: {exc}"
        except Exception as exc:  # noqa: BLE001
            log.exception("job %s failed", job_id)
            m["status"] = "failed"
            m["error"] = f"{type(exc).__name__}: {exc}"[:300]
            with self._lock:
                self._write_json(job_id, "results.json", list(self.live.get(job_id, [])))
        finally:
            m["finished_at"] = now_iso()
            self._write_meta(m)
            with self._lock:
                self.live.pop(job_id, None)
            shutil.rmtree(stage, ignore_errors=True)  # originals are never retained
            log.info("job %s %s (%d/%d)", job_id, m["status"], m["processed"], m["total"])

    # ------------------------------------------------------------ housekeeping
    def cleanup(self):
        now = time.time()
        for d in self.staging_dir.glob("*"):
            if now - d.stat().st_mtime > self.s.staging_ttl_minutes * 60:
                shutil.rmtree(d, ignore_errors=True)
        if self.s.retention_hours > 0:
            cutoff = datetime.now(timezone.utc) - timedelta(hours=self.s.retention_hours)
            for m in list(self.meta.values()):
                if m["status"] not in ACTIVE and datetime.fromisoformat(m["created_at"]) < cutoff:
                    log.info("retention: deleting job %s", m["id"])
                    self.delete(m["id"])

    # ------------------------------------------------------------ aggregate stats
    def stats(self) -> dict:
        ms = [m for m in self.meta.values()]
        days: dict[str, int] = {}
        for m in ms:
            day = m["created_at"][:10]
            days[day] = days.get(day, 0) + m["succeeded"]
        today = datetime.now(timezone.utc).date()
        activity = [{"date": (today - timedelta(days=k)).isoformat(),
                     "images": days.get((today - timedelta(days=k)).isoformat(), 0)} for k in range(13, -1, -1)]
        return {
            "total_jobs": len(ms),
            "total_images": sum(m["succeeded"] for m in ms),
            "failed_images": sum(m["failed"] for m in ms),
            "accepted": sum(m["accepted"] for m in ms),
            "rejected": sum(m["rejected"] for m in ms),
            "species_ood": sum(m["species_ood"] for m in ms),
            "condition_ood": sum(m["condition_ood"] for m in ms),
            "recent": self.list()[:6],
            "activity": activity,
        }
