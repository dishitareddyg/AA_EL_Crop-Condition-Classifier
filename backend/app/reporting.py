"""Results querying, prediction statistics, CSV/JSON/PDF exports."""
from __future__ import annotations

import csv
import io
from collections import Counter
from datetime import datetime, timezone
from typing import Any

import numpy as np

SORTABLE = {"filename", "species_prediction", "species_confidence", "species_ood_score", "species_decision",
            "condition_prediction", "condition_confidence", "condition_ood_score", "condition_decision",
            "overall_status", "processing_ms", "index"}

CSV_COLUMNS = ["image_path", "processing_status", "error", "width", "height", "predicted_species",
               "species_confidence", "species_ood_score", "species_threshold", "species_decision",
               "predicted_condition", "condition_confidence", "condition_ood_score", "condition_threshold",
               "condition_decision", "crop_consistent", "overall_status", "processing_ms",
               "gt_ood_type", "gt_species_label", "gt_condition_label"]


def _tri(v: bool | None) -> str:
    return "" if v is None else str(bool(v)).lower()


def filter_results(rows: list[dict], *, search: str | None, species: str | None, condition: str | None,
                   decision: str | None, status: str | None, species_ood: bool | None,
                   condition_ood: bool | None) -> list[dict]:
    out = rows
    if search:
        q = search.lower()
        out = [r for r in out if q in r["path"].lower()]
    if species:
        out = [r for r in out if r["species_prediction"] == species]
    if condition:
        out = [r for r in out if r["condition_prediction"] == condition]
    if status:
        out = [r for r in out if r["overall_status"] == status]
    if decision == "accepted":
        out = [r for r in out if r["overall_status"] == "prediction_available"]
    elif decision == "rejected":
        out = [r for r in out if r["status"] == "ok" and r["overall_status"] != "prediction_available"]
    elif decision == "failed":
        out = [r for r in out if r["status"] != "ok"]
    if species_ood is not None:
        out = [r for r in out if bool(r["species_rejected"]) == species_ood and r["status"] == "ok"]
    if condition_ood is not None:
        out = [r for r in out if bool(r["condition_rejected"]) == condition_ood and r["status"] == "ok"]
    return out


def sort_results(rows: list[dict], sort: str, order: str) -> list[dict]:
    if sort not in SORTABLE:
        sort = "index"
    have = [r for r in rows if r.get(sort) is not None]
    none = [r for r in rows if r.get(sort) is None]
    have.sort(key=lambda r: (r[sort].lower() if isinstance(r[sort], str) else r[sort]), reverse=(order == "desc"))
    return have + none  # missing values always last


def facets(rows: list[dict]) -> dict:
    return {
        "species": sorted({r["species_prediction"] for r in rows if r["species_prediction"]}),
        "conditions": sorted({r["condition_prediction"] for r in rows if r["condition_prediction"]}),
        "statuses": sorted({r["overall_status"] for r in rows if r["overall_status"]}),
    }


def _hist(values: list[float], threshold: float | None, bins: int = 25) -> dict | None:
    if not values:
        return None
    lo, hi = min(values), max(values)
    if threshold is not None:
        lo, hi = min(lo, threshold), max(hi, threshold)
    if hi - lo < 1e-9:
        hi = lo + 1e-6
    edges = np.linspace(lo, hi, bins + 1)
    counts = np.histogram(values, bins=edges)[0]
    return {"threshold": threshold, "bins": [{"start": round(float(edges[i]), 4), "end": round(float(edges[i + 1]), 4),
                                               "count": int(counts[i])} for i in range(bins)]}


def prediction_statistics(rows: list[dict]) -> dict[str, Any]:
    """Prediction statistics only. These are NOT accuracy: no ground truth is involved."""
    ok = [r for r in rows if r["status"] == "ok"]
    times = [r["processing_ms"] for r in ok if r["processing_ms"] is not None]
    status = Counter(r["overall_status"] for r in ok)
    sp = Counter(r["species_prediction"] for r in ok if r["species_prediction"])
    cond = Counter(r["condition_prediction"] for r in ok if r["condition_prediction"])
    sp_thr = next((r["species_threshold"] for r in ok), None)
    c_thr = next((r["condition_threshold"] for r in ok), None)
    accepted = status.get("prediction_available", 0)
    return {
        "total_images": len(rows),
        "processed_ok": len(ok),
        "failed": len(rows) - len(ok),
        "accepted": accepted,
        "rejected": len(ok) - accepted,
        "species_ood_detections": sum(1 for r in ok if r["species_rejected"]),
        "condition_ood_detections": sum(1 for r in ok if r["condition_rejected"]),
        "avg_processing_ms": round(float(np.mean(times)), 2) if times else None,
        "status_distribution": [{"name": k, "value": v} for k, v in status.most_common()],
        "species_distribution": [{"name": k, "value": v} for k, v in sp.most_common()],
        "condition_distribution": [{"name": k, "value": v} for k, v in cond.most_common()],
        "species_score_histogram": _hist([r["species_ood_score"] for r in ok if r["species_ood_score"] is not None], sp_thr),
        "condition_score_histogram": _hist([r["condition_ood_score"] for r in ok if r["condition_ood_score"] is not None], c_thr),
        "note": "Prediction statistics only. Without ground-truth labels these are not accuracy or model-quality measures.",
    }


def results_csv(rows: list[dict]) -> str:
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(CSV_COLUMNS)
    for r in rows:
        gt = r.get("ground_truth") or {}
        w.writerow([r["path"], r["status"], r.get("error") or "", r["width"] or "", r["height"] or "",
                    r["species_prediction"] or "", r["species_confidence"] if r["species_confidence"] is not None else "",
                    r["species_ood_score"] if r["species_ood_score"] is not None else "",
                    r.get("species_threshold") if r.get("species_threshold") is not None else "",
                    r["species_decision"] or "", r["condition_prediction"] or "",
                    r["condition_confidence"] if r["condition_confidence"] is not None else "",
                    r["condition_ood_score"] if r["condition_ood_score"] is not None else "",
                    r.get("condition_threshold") if r.get("condition_threshold") is not None else "",
                    r["condition_decision"] or "", _tri(r["crop_consistent"]), r["overall_status"] or "",
                    r["processing_ms"] if r["processing_ms"] is not None else "",
                    gt.get("ood_type", ""), gt.get("species_label") or "", gt.get("condition_label") or ""])
    return out.getvalue()


def build_report_json(meta: dict, model_info: dict, stats: dict, metrics: dict | None) -> dict:
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset_summary": {"name": meta["name"], "type": meta["type"], "job_id": meta["id"],
                            "created_at": meta["created_at"], "total_images": meta["total"],
                            "has_ground_truth": meta["has_ground_truth"]},
        "model": {k: model_info[k] for k in ("model_name", "model_version", "architecture", "input_size", "ood")},
        "reported_evaluation_summary": model_info["evaluation_summary"],
        "processing_summary": {k: meta[k] for k in ("status", "processed", "succeeded", "failed", "started_at", "finished_at")},
        "prediction_statistics": {k: v for k, v in stats.items() if not k.endswith("histogram")},
        "ground_truth_evaluation": metrics,
        "limitations": LIMITATIONS,
    }


LIMITATIONS = [
    "Candidate A is a research model, not a validated diagnostic system; outputs are model predictions, not agricultural diagnoses.",
    "The species head and condition head are independent; crop consistency is reported, not enforced.",
    "The condition prototype bank covers 19 of 31 condition classes and showed weak condition-OOD performance on the external PlantDoc test (AUROC 0.515, 0/31 unknown diseases rejected). Condition OOD decisions should not be considered reliable.",
    "High classification accuracy does not imply strong OOD detection; species OOD and condition OOD are separate tasks.",
    "Condition OOD scores are computed only for images the species gate accepted.",
    "Prediction statistics from uploads without ground truth are not accuracy measures.",
]


def build_pdf(report: dict) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], textColor=colors.HexColor("#14532d"), fontSize=20)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], textColor=colors.HexColor("#166534"), spaceBefore=10)
    body = ParagraphStyle("b", parent=ss["BodyText"], fontSize=9, leading=12)
    small = ParagraphStyle("s", parent=body, fontSize=8, leading=10)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=14 * mm,
                            bottomMargin=14 * mm, title="AgriVision AI evaluation report")

    def tbl(data, widths=None, header=True):
        t = Table([[Paragraph(str(c), small) for c in row] for row in data], colWidths=widths, repeatRows=1 if header else 0)
        st = [("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#cbd5d1")), ("VALIGN", (0, 0), (-1, -1), "TOP")]
        if header:
            st.append(("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dcfce7")))
        t.setStyle(TableStyle(st))
        return t

    f = lambda v, d=4: "n/a" if v is None else (f"{v:.{d}f}" if isinstance(v, float) else str(v))  # noqa: E731
    ds, ps, st = report["dataset_summary"], report["processing_summary"], report["prediction_statistics"]
    m = report["model"]
    el = [Paragraph("AgriVision AI — Evaluation Report", h1),
          Paragraph(f"Generated: {report['generated_at']} (UTC)", body), Spacer(1, 6),
          Paragraph("1. Dataset summary", h2),
          tbl([["Name", ds["name"]], ["Analysis type", ds["type"]], ["Job ID", ds["job_id"]],
               ["Analysed at", ds["created_at"]], ["Images in dataset", ds["total_images"]],
               ["Ground truth supplied", "yes" if ds["has_ground_truth"] else "no"]], [45 * mm, 125 * mm], False),
          Paragraph("2. Model information", h2),
          tbl([["Model", f"{m['model_name']} — {m['model_version']}"], ["Input size", "x".join(map(str, m["input_size"]))],
               ["Species OOD", f"Energy, reject if score > {m['ood']['species']['threshold']:.6f}"],
               ["Condition OOD", f"Prototype distance, reject if score > {m['ood']['condition']['threshold']:.6f} "
                                 f"({m['ood']['condition']['prototype_count']} prototypes)"]], [45 * mm, 125 * mm], False),
          Paragraph("3. Processing summary", h2),
          tbl([["Status", ps["status"]], ["Processed / succeeded / failed", f"{ps['processed']} / {ps['succeeded']} / {ps['failed']}"],
               ["Accepted predictions", st["accepted"]], ["Rejected predictions", st["rejected"]],
               ["Species OOD detections", st["species_ood_detections"]],
               ["Condition OOD detections", st["condition_ood_detections"]],
               ["Mean inference time (ms)", f(st["avg_processing_ms"], 1)]], [60 * mm, 110 * mm], False),
          Paragraph("These are prediction statistics, not accuracy: no ground truth is involved.", small)]

    gt = report.get("ground_truth_evaluation")
    el.append(Paragraph("4. Classification metrics", h2))
    if not gt:
        el.append(Paragraph("No ground-truth CSV was supplied; classification and OOD metrics are not available.", body))
    else:
        for key, title in (("species_classification", "Species"), ("condition_classification", "Condition")):
            c = gt.get(key, {})
            if not c.get("available"):
                el.append(Paragraph(f"{title}: not available (no eligible accepted samples).", body))
                continue
            el.append(Paragraph(f"<b>{title}</b> — {c['eligible_subset']}; n={c['n']} of {c['n_eligible']} eligible "
                                f"(coverage {c['coverage']:.1%}).", body))
            el.append(tbl([["Accuracy (accepted)", "Balanced acc.", "Macro P", "Macro R", "Macro F1", "Weighted F1", "End-to-end acc."],
                           [f(c["accuracy"]), f(c["balanced_accuracy"]), f(c["macro_precision"]), f(c["macro_recall"]),
                            f(c["macro_f1"]), f(c["weighted_f1"]), f(c["end_to_end_accuracy"])]]))
        el.append(Paragraph("5. OOD detection metrics", h2))
        for key, title in (("species_ood", "Species OOD (energy)"), ("condition_ood", "Condition OOD (prototype distance)")):
            o = gt.get(key, {})
            if not o.get("available"):
                el.append(Paragraph(f"{title}: ranking metrics not available. {' '.join(o.get('notes', []))}", body))
                continue
            el.append(Paragraph(f"<b>{title}</b> — known n={o['n_known']}, unknown n={o['n_unknown']}.", body))
            el.append(tbl([["AUROC", "AUPR", "FPR@TPR90", "FPR@TPR95", "Known rejected", "Known accepted", "Unknown rejected"],
                           [f(o["auroc"]), f(o["aupr"]), f(o["fpr_at_tpr90"]), f(o["fpr_at_tpr95"]),
                            f(o.get("known_rejection_rate")), f(o.get("known_acceptance_rate")), f(o.get("unknown_rejection_rate"))]]))
        el.append(Paragraph("6. Per-class metrics", h2))
        for key, title in (("species_classification", "Species"), ("condition_classification", "Condition")):
            c = gt.get(key, {})
            if c.get("available"):
                el.append(Paragraph(f"<b>{title}</b>", body))
                el.append(tbl([["Class", "Precision", "Recall", "F1", "Support"]] +
                              [[p["label"], f(p["precision"], 3), f(p["recall"], 3), f(p["f1"], 3), p["support"]] for p in c["per_class"]],
                              [80 * mm, 22 * mm, 22 * mm, 22 * mm, 22 * mm]))
        if gt.get("unavailable"):
            el.append(Paragraph("Metrics that could not be computed", h2))
            el.append(tbl([["Metric", "Reason"]] + [[u["metric"], u["reason"]] for u in gt["unavailable"]], [60 * mm, 110 * mm]))
    el.append(Paragraph("7. Important limitations", h2))
    for l in report["limitations"]:
        el.append(Paragraph("• " + l, body))
    doc.build(el)
    return buf.getvalue()
