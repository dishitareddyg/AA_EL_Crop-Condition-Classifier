"""AgriVision AI inference API (FastAPI)."""
from __future__ import annotations

import hmac
import io
import json
import logging
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from PIL import Image

from .config import Settings, get_settings
from .errors import ApiError
from .evaluation import OOD_TYPE_DESCRIPTIONS, REQUIRED_COLUMNS, build_template_csv, parse_ground_truth
from .jobs import JobStore
from .predictor import PredictorService
from .reporting import (build_pdf, build_report_json, facets, filter_results, prediction_statistics, results_csv,
                        sort_results)
from .zip_utils import check_image_header, inspect_zip

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("agrivision")

SINGLE_EXT = {"JPEG", "PNG", "WEBP"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    log.info("loading model from %s on %s", s.model_dir, s.device)
    svc = PredictorService(s)
    app.state.svc = svc
    app.state.store = JobStore(s, svc)
    stop = threading.Event()

    def janitor():
        while not stop.wait(600):
            try:
                app.state.store.cleanup()
            except Exception:  # noqa: BLE001
                log.exception("cleanup failed")

    app.state.store.cleanup()
    threading.Thread(target=janitor, daemon=True).start()
    log.info("model ready")
    yield
    stop.set()


app = FastAPI(title="AgriVision AI API", version="1.0.0", lifespan=lifespan,
              description="Crop species / condition classification with OOD rejection (Candidate A).")

_s = get_settings()
app.add_middleware(CORSMiddleware, allow_origins=_s.cors_origin_list, allow_methods=["*"], allow_headers=["*"],
                   expose_headers=["Content-Disposition"], allow_credentials=False)


@app.exception_handler(ApiError)
async def api_error_handler(_: Request, exc: ApiError):
    return JSONResponse(status_code=exc.status, content={"error": {"code": exc.code, "message": exc.message, "details": exc.details}})


@app.exception_handler(Exception)
async def unhandled(_: Request, exc: Exception):
    log.exception("unhandled error")
    return JSONResponse(status_code=500, content={"error": {"code": "internal_error", "message": "Unexpected server error.", "details": None}})


def require_key(request: Request, s: Settings = Depends(get_settings)):
    if s.api_key:
        supplied = request.headers.get("x-api-key", "")
        if not hmac.compare_digest(supplied, s.api_key):
            raise ApiError(401, "unauthorized", "A valid X-API-Key header is required.")


def store(request: Request) -> JobStore:
    return request.app.state.store


def svc(request: Request) -> PredictorService:
    return request.app.state.svc


async def save_upload(file: UploadFile, dest: Path, max_bytes: int, what: str) -> int:
    size = 0
    with open(dest, "wb") as out:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > max_bytes:
                out.close()
                dest.unlink(missing_ok=True)
                raise ApiError(413, "file_too_large", f"{what} exceeds the {max_bytes // (1024 * 1024)} MB limit.")
            out.write(chunk)
    return size


async def read_limited(file: UploadFile, max_bytes: int, what: str) -> bytes:
    data = await file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ApiError(413, "file_too_large", f"{what} exceeds the {max_bytes // (1024 * 1024)} MB limit.")
    return data


# --------------------------------------------------------------------------- health / info
@app.get("/api/health", tags=["system"])
def health(request: Request):
    ready = hasattr(request.app.state, "svc")
    return {"status": "ok" if ready else "starting", "model_loaded": ready}


@app.get("/api/model", tags=["system"], dependencies=[Depends(require_key)])
def model_info(request: Request, s: Settings = Depends(get_settings)):
    info = svc(request).info()
    info["limits"] = {
        "max_zip_mb": s.max_zip_mb, "max_uncompressed_mb": s.max_uncompressed_mb,
        "max_images_per_batch": s.max_images_per_batch, "max_image_mb": s.max_image_mb,
        "max_single_image_mb": s.max_single_image_mb, "max_image_pixels": s.max_image_pixels,
        "retention_hours": s.retention_hours,
    }
    info["ground_truth_format"] = {"columns": REQUIRED_COLUMNS, "ood_types": OOD_TYPE_DESCRIPTIONS,
                                   "condition_label_format": "Crop|||Condition (see condition_classes[].joint_label)"}
    return info


# --------------------------------------------------------------------------- single image
@app.post("/api/predict", tags=["single"], dependencies=[Depends(require_key)])
async def predict_single(request: Request, file: UploadFile = File(...), s: Settings = Depends(get_settings)):
    data = await read_limited(file, int(s.max_single_image_mb * 1024 * 1024), "Image")
    try:
        w, h = check_image_header(data, s)
        img = Image.open(io.BytesIO(data))
        img.load()
    except ValueError as exc:
        raise ApiError(400, "invalid_image", f"Could not use this image: {exc}. Supported: JPG, PNG, WEBP.") from exc
    except Exception as exc:  # noqa: BLE001
        raise ApiError(400, "invalid_image", f"Image appears corrupted ({type(exc).__name__}).") from exc
    from starlette.concurrency import run_in_threadpool
    raw, ms = await run_in_threadpool(svc(request).predict, img)
    name = Path(file.filename or "pasted-image").name[:120]
    meta, rec = await run_in_threadpool(store(request).record_single, name, img, raw, ms, w, h, len(data))
    return {"job": meta, "result": rec}


# --------------------------------------------------------------------------- batch
@app.post("/api/batch/inspect", tags=["batch"], dependencies=[Depends(require_key)])
async def batch_inspect(request: Request, file: UploadFile = File(...), s: Settings = Depends(get_settings)):
    st = store(request)
    uid, d = st.new_stage()
    try:
        size = await save_upload(file, d / "archive.zip", int(s.max_zip_mb * 1024 * 1024), "ZIP archive")
        from starlette.concurrency import run_in_threadpool
        insp = await run_in_threadpool(inspect_zip, d / "archive.zip", s)
    except Exception:
        import shutil
        shutil.rmtree(d, ignore_errors=True)
        raise
    (d / "inspect.json").write_text(json.dumps({"images": insp.images, "invalid_images": insp.invalid_images,
                                                "filename": file.filename}))
    n = len(insp.images)
    return {"upload_id": uid, "filename": file.filename, "size_bytes": size, **insp.summary(),
            "invalid_samples": insp.invalid_images[:20],
            "image_samples": [i["path"] for i in insp.images[:10]],
            "estimated_seconds": round(n * svc(request).avg_ms / 1000.0, 1),
            "estimate_note": "Rough estimate from recent inference speed on this server."}


@app.get("/api/evaluation/template", tags=["evaluation"], dependencies=[Depends(require_key)])
def gt_template(request: Request):
    v = svc(request)
    return Response(build_template_csv(v.species_labels, v.condition_labels), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="ground_truth_template.csv"'})


@app.post("/api/evaluation/validate", tags=["evaluation"], dependencies=[Depends(require_key)])
async def gt_validate(request: Request, upload_id: str = Form(...), ground_truth: UploadFile = File(...),
                      s: Settings = Depends(get_settings)):
    st, v = store(request), svc(request)
    d = st.stage_dir(upload_id)
    insp = json.loads((d / "inspect.json").read_text())
    data = await read_limited(ground_truth, int(s.max_csv_mb * 1024 * 1024), "CSV")
    rep = parse_ground_truth(data, [i["path"] for i in insp["images"]], v.species_labels, v.condition_labels)
    rep.pop("rows")
    return rep


@app.post("/api/batch/jobs", tags=["batch"], dependencies=[Depends(require_key)])
async def batch_create(request: Request, upload_id: str = Form(...), name: str | None = Form(None),
                       ground_truth: UploadFile | None = File(None), s: Settings = Depends(get_settings)):
    st, v = store(request), svc(request)
    d = st.stage_dir(upload_id)
    insp = json.loads((d / "inspect.json").read_text())
    gt = None
    if ground_truth is not None and ground_truth.filename:
        data = await read_limited(ground_truth, int(s.max_csv_mb * 1024 * 1024), "CSV")
        rep = parse_ground_truth(data, [i["path"] for i in insp["images"]], v.species_labels, v.condition_labels)
        if not rep["valid"]:
            raise ApiError(422, "invalid_ground_truth", "The ground-truth CSV has validation errors.",
                           {"errors": rep["errors"][:50], "n_errors": rep["n_errors"]})
        gt = rep["rows"]
    label = (name or insp.get("filename") or "batch").strip()[:120]
    return st.create_batch(upload_id, label, gt)


# --------------------------------------------------------------------------- jobs
@app.get("/api/jobs", tags=["jobs"], dependencies=[Depends(require_key)])
def jobs_list(request: Request):
    return {"jobs": store(request).list()}


@app.get("/api/jobs/{job_id}", tags=["jobs"], dependencies=[Depends(require_key)])
def job_get(request: Request, job_id: str):
    m = store(request).get(job_id)
    pct = round(100 * m["processed"] / m["total"], 1) if m["total"] else 0
    return {**m, "progress_pct": pct, "errors": m["failed"]}


@app.post("/api/jobs/{job_id}/cancel", tags=["jobs"], dependencies=[Depends(require_key)])
def job_cancel(request: Request, job_id: str):
    return store(request).cancel(job_id)


@app.delete("/api/jobs/{job_id}", tags=["jobs"], dependencies=[Depends(require_key)])
def job_delete(request: Request, job_id: str):
    store(request).delete(job_id)
    return {"deleted": job_id}


@app.get("/api/jobs/{job_id}/results", tags=["jobs"], dependencies=[Depends(require_key)])
def job_results(request: Request, job_id: str, page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=200),
                search: str | None = None, species: str | None = None, condition: str | None = None,
                decision: str | None = Query(None, pattern="^(accepted|rejected|failed)$"),
                status: str | None = None, species_ood: bool | None = None, condition_ood: bool | None = None,
                sort: str = "index", order: str = Query("asc", pattern="^(asc|desc)$")):
    st = store(request)
    meta = st.get(job_id)
    rows = st.results(job_id)
    f = filter_results(rows, search=search, species=species, condition=condition, decision=decision,
                       status=status, species_ood=species_ood, condition_ood=condition_ood)
    f = sort_results(f, sort, order)
    start = (page - 1) * page_size
    items = [{k: v for k, v in r.items() if k != "raw"} for r in f[start:start + page_size]]
    return {"job": meta, "total_filtered": len(f), "page": page, "page_size": page_size, "items": items,
            "facets": facets(rows)}


@app.get("/api/jobs/{job_id}/results/{index}", tags=["jobs"], dependencies=[Depends(require_key)])
def job_result_one(request: Request, job_id: str, index: int):
    rows = store(request).results(job_id)
    for r in rows:
        if r["index"] == index:
            return r
    raise ApiError(404, "result_not_found", "No such image in this analysis.")


@app.get("/api/jobs/{job_id}/summary", tags=["jobs"], dependencies=[Depends(require_key)])
def job_summary(request: Request, job_id: str):
    st = store(request)
    return {"job": st.get(job_id), "statistics": prediction_statistics(st.results(job_id))}


@app.get("/api/jobs/{job_id}/metrics", tags=["evaluation"], dependencies=[Depends(require_key)])
def job_metrics(request: Request, job_id: str):
    st = store(request)
    m = st.get(job_id)
    if not m["has_ground_truth"]:
        raise ApiError(404, "no_ground_truth", "This analysis was run without a ground-truth CSV, so no evaluation metrics exist.")
    metrics = st.metrics(job_id)
    if metrics is None:
        raise ApiError(409, "metrics_pending", "Evaluation metrics are not ready yet.")
    return {"job": m, "metrics": metrics}


@app.get("/api/jobs/{job_id}/thumbnail/{index}", tags=["jobs"], dependencies=[Depends(require_key)])
def job_thumb(request: Request, job_id: str, index: int):
    st = store(request)
    st.get(job_id)
    p = st.thumb_path(job_id, index)
    if not p.exists():
        raise ApiError(404, "thumbnail_not_found", "Thumbnail not available.")
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@app.get("/api/jobs/{job_id}/export/{kind}", tags=["export"], dependencies=[Depends(require_key)])
def job_export(request: Request, job_id: str, kind: str):
    st, v = store(request), svc(request)
    meta = st.get(job_id)
    rows = st.results(job_id)
    base = f"agrivision_{job_id}"

    def att(body, mime, ext):
        return Response(body, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{base}_{ext}"'})

    if kind == "results.csv":
        return att(results_csv(rows), "text/csv", "results.csv")
    if kind == "results.json":
        return att(json.dumps({"job": meta, "results": rows}, indent=1), "application/json", "results.json")
    metrics = st.metrics(job_id) if meta["has_ground_truth"] else None
    if kind == "metrics.json":
        if metrics is None:
            raise ApiError(404, "no_ground_truth", "No evaluation metrics: this analysis had no ground-truth CSV.")
        return att(json.dumps({"job": meta, "metrics": metrics}, indent=1), "application/json", "metrics.json")
    if kind in ("report.pdf", "report.json"):
        rep = build_report_json(meta, v.info(), prediction_statistics(rows), metrics)
        if kind == "report.json":
            return att(json.dumps(rep, indent=1), "application/json", "report.json")
        return att(build_pdf(rep), "application/pdf", "report.pdf")
    raise ApiError(404, "unknown_export", "Unknown export. Use results.csv, results.json, metrics.json, report.pdf or report.json.")


@app.get("/api/stats", tags=["jobs"], dependencies=[Depends(require_key)])
def stats(request: Request):
    return store(request).stats()
