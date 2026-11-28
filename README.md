# AgriVision AI — Intelligent Crop Analysis

Dashboard for the Candidate A crop-condition model (EfficientNet-B0 multitask, species Energy OOD, condition prototype-distance OOD).

```
model/      your deployment package, unmodified (inference.py is imported as-is)
backend/    FastAPI + PyTorch inference service (Docker)
frontend/   Next.js 15 + TypeScript + Tailwind + Recharts (Vercel)
```

## Architecture
- Browser → **FastAPI backend directly** (CORS-restricted). Vercel serverless functions cap request bodies at ~4.5 MB, so a Next.js proxy cannot carry ZIP uploads. The frontend therefore holds **no secrets**: only a public `NEXT_PUBLIC_API_URL`. If you want a gate, set `AGRI_API_KEY` on the backend and type the key in *Settings* (stored in your browser only).
- `backend/app/predictor.py` loads `model/inference.py` by path and calls `CropConditionPredictor.predict` unchanged. Decisions shown in the UI are the model's own flags/status; the frontend adds no decision rules.
- Batches run as async jobs (single worker thread, one forward pass at a time); the UI polls `/api/jobs/{id}`.
- **Persistence**: JSON files under `AGRI_DATA_DIR` (`jobs/<id>/job.json, results.json, metrics.json, thumbs/`). No database. Uploaded ZIPs are deleted when a job ends; only 384 px JPEG thumbnails are kept, until `AGRI_RETENTION_HOURS` (default 168 h; 0 = forever). **Limitation:** on hosts with ephemeral disks (Render free, Railway w/o volume) history is lost on redeploy/restart — attach a persistent disk mounted at `/data`. Single-instance only (in-process job state).

## Run locally
```bash
# backend (Python 3.10+)
cd backend && pip install -r requirements.txt
uvicorn app.main:app --port 8000          # docs: http://localhost:8000/docs
# frontend
cd frontend && npm install && npm run dev  # http://localhost:3000
```
Tests (real model, synthetic images): `cd backend && pytest -q`.

## Deploy
**Backend** (Render / Railway / Fly / any Docker host). Build context = repo root, Dockerfile = `backend/Dockerfile`. Use ≥2 GB RAM, a persistent disk at `/data`, and set:

| Variable | Purpose |
|---|---|
| `AGRI_CORS_ORIGINS` | e.g. `https://your-app.vercel.app` (comma-separated, required) |
| `AGRI_API_KEY` | optional shared key (`X-API-Key`) |
| `AGRI_RETENTION_HOURS`, `AGRI_MAX_ZIP_MB`, `AGRI_MAX_UNCOMPRESSED_MB`, `AGRI_MAX_IMAGES_PER_BATCH`, `AGRI_MAX_IMAGE_MB`, `AGRI_MAX_IMAGE_PIXELS`, `AGRI_DEVICE` | limits / runtime (see `backend/app/config.py`) |

Health check path: `/api/health`.

**Frontend** (Vercel): import the repo, set *Root Directory* = `frontend`, add env `NEXT_PUBLIC_API_URL=https://<your-backend>`, deploy. Then add the Vercel URL to `AGRI_CORS_ORIGINS`.

## Ground-truth CSV
Columns `image_path, species_label, condition_label, ood_type` (download a template in the app; see `example_ground_truth.csv`).
- `known` — species + condition required; condition is the joint label `Crop|||Condition` and its crop must match `species_label`.
- `unknown_condition` — species required, condition empty.
- `unknown_species` — both empty.
- `ambiguous` — excluded from all metrics.
`ood_type` is always required (blank is an error, never assumed). Unknown/inconsistent labels, duplicate rows and paths missing from the ZIP are reported per row; images without a row are excluded, not treated as negatives.

## Metric definitions
- Classification metrics use only images the model **accepted** (inference.py withholds labels on rejection); coverage and end-to-end accuracy (rejection = error) are shown beside them.
- OOD metrics use raw continuous scores (larger = more OOD, unknown = positive class): AUROC, AUPR, FPR@90/95% TPR. Rejection/acceptance rates use the model's binary decision.
- Species OOD: known-species rows vs `unknown_species`. Condition OOD: `known` vs `unknown_condition`, only where a condition score exists (inference.py skips it after a species rejection).
- Metrics that cannot be computed are listed with the reason.

## API (interactive docs at `/docs`)
`GET /api/health` · `GET /api/model` · `POST /api/predict` (multipart `file`) · `POST /api/batch/inspect` (`file`=zip → `upload_id`) · `GET /api/evaluation/template` · `POST /api/evaluation/validate` (`upload_id`, `ground_truth`) · `POST /api/batch/jobs` (`upload_id`, `name`, optional `ground_truth`) · `GET /api/jobs` · `GET|DELETE /api/jobs/{id}` · `POST /api/jobs/{id}/cancel` · `GET /api/jobs/{id}/results` (page, page_size, search, species, condition, decision, status, species_ood, condition_ood, sort, order) · `GET /api/jobs/{id}/results/{index}` · `/summary` · `/metrics` · `/thumbnail/{index}` · `/export/{results.csv|results.json|metrics.json|report.pdf|report.json}` · `GET /api/stats`.
Errors: `{"error": {"code", "message", "details"}}`.

## Security
ZIPs are streamed member-by-member in memory (nothing extracted by name); archives with `..`/absolute paths are rejected; limits on archive size, decompressed size, entry count, compression ratio, per-image bytes and pixels; hidden/`__MACOSX`/non-image/unsupported files are ignored; corrupt images fail individually without stopping a batch.

## Known limitations
- Condition OOD is weak (19 of 31 prototypes; PlantDoc AUROC 0.515, 0/31 unknown diseases rejected); the UI says so wherever condition decisions appear.
- `evaluation_summary.json` has no balanced accuracy and no PlantVillage OOD metrics; the UI shows "not reported" rather than inventing them.
- Research candidate, not a validated diagnostic system.
