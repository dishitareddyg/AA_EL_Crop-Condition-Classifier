"""Ground-truth CSV validation and metric computation.

Metrics are computed on explicitly defined subsets only. Raw continuous OOD scores are used for
AUROC / AUPR / FPR@TPR; binary accept/reject flags are used only for the rejection/acceptance
rates. Score direction (both OOD scores): larger = more OOD-like, so "unknown" is the positive class.
"""
from __future__ import annotations

import csv
import difflib
import io
from collections import Counter
from typing import Any

import numpy as np
from sklearn.metrics import (
    average_precision_score,
    balanced_accuracy_score,
    confusion_matrix,
    precision_recall_curve,
    precision_recall_fscore_support,
    roc_auc_score,
    roc_curve,
)

from .predictor import CROP_COND_SEP
from .zip_utils import normalize_path

REQUIRED_COLUMNS = ["image_path", "species_label", "condition_label", "ood_type"]
OOD_TYPES = ["known", "unknown_condition", "unknown_species", "ambiguous"]
OOD_TYPE_DESCRIPTIONS = {
    "known": "Known species AND known condition. species_label and condition_label are both required.",
    "unknown_condition": "Known species, unknown disease/condition. species_label required; condition_label must be empty.",
    "unknown_species": "Species not in the model's 11 known species. species_label and condition_label must be empty.",
    "ambiguous": "Ambiguous or unsupported sample. Kept in prediction statistics but excluded from ALL metrics.",
}
_ALIASES = {
    "known": "known", "id": "known", "in_distribution": "known", "known_known": "known",
    "known_species_known_condition": "known",
    "unknown_condition": "unknown_condition", "unknown_disease": "unknown_condition",
    "known_species_unknown_condition": "unknown_condition", "known_species_unknown_disease": "unknown_condition",
    "unknown_species": "unknown_species", "unknown_crop": "unknown_species", "ood_species": "unknown_species",
    "ambiguous": "ambiguous", "unsupported": "ambiguous",
}
MAX_REPORTED_ERRORS = 200


# ---------------------------------------------------------------- template / validation
def build_template_csv(species_labels: list[str], condition_labels: list[str]) -> str:
    """Example rows are generated from the real class mappings, never hardcoded."""
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(REQUIRED_COLUMNS)
    sp = species_labels[0]
    cond = next(c for c in condition_labels if c.startswith(sp + CROP_COND_SEP))
    sp2 = species_labels[-1]
    w.writerow([f"folder/leaf_001.jpg", sp, cond, "known"])
    w.writerow([f"folder/leaf_002.jpg", sp2, "", "unknown_condition"])
    w.writerow([f"folder/leaf_003.jpg", "", "", "unknown_species"])
    w.writerow([f"folder/leaf_004.jpg", "", "", "ambiguous"])
    return out.getvalue()


def _suggest(value: str, options: list[str]) -> str:
    m = difflib.get_close_matches(value, options, n=3, cutoff=0.5)
    return f" Did you mean: {', '.join(m)}?" if m else ""


def parse_ground_truth(csv_bytes: bytes, zip_paths: list[str], species_labels: list[str],
                       condition_labels: list[str]) -> dict[str, Any]:
    """Validate a ground-truth CSV against the model's label sets and the archive contents.

    Returns {valid, errors, warnings, rows: {zip_path: gt}, counts, unlabelled_images}.
    """
    errors: list[dict] = []
    warnings: list[str] = []

    def err(row, field, msg):
        if len(errors) < MAX_REPORTED_ERRORS:
            errors.append({"row": row, "field": field, "message": msg})

    try:
        text = csv_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        return {"valid": False, "errors": [{"row": None, "field": None, "message": "CSV must be UTF-8 encoded."}],
                "warnings": [], "rows": {}, "counts": {}, "unlabelled_images": len(zip_paths), "n_rows": 0}
    reader = csv.DictReader(io.StringIO(text))
    header = [h.strip() for h in (reader.fieldnames or [])]
    missing = [c for c in REQUIRED_COLUMNS if c not in header]
    if missing:
        return {"valid": False,
                "errors": [{"row": 1, "field": None,
                            "message": f"Missing required column(s): {', '.join(missing)}. Expected: {', '.join(REQUIRED_COLUMNS)}."}],
                "warnings": [], "rows": {}, "counts": {}, "unlabelled_images": len(zip_paths), "n_rows": 0}

    sp_lower = {s.lower(): s for s in species_labels}
    cond_lower = {c.lower(): c for c in condition_labels}
    by_norm = {p: p for p in zip_paths}
    by_lower: dict[str, list[str]] = {}
    by_base: dict[str, list[str]] = {}
    for p in zip_paths:
        by_lower.setdefault(p.lower(), []).append(p)
        by_base.setdefault(p.rsplit("/", 1)[-1], []).append(p)

    rows: dict[str, dict] = {}
    seen: set[str] = set()
    n_rows = 0
    for line_no, rec in enumerate(reader, start=2):
        rec = {(k or "").strip(): (v or "").strip() for k, v in rec.items()}
        if not any(rec.values()):
            continue
        n_rows += 1
        before = len(errors)
        path = rec.get("image_path", "")
        if not path:
            err(line_no, "image_path", "image_path is empty.")
            continue
        norm = normalize_path(path)
        match = by_norm.get(norm)
        if match is None and len(by_lower.get(norm.lower(), [])) == 1:
            match = by_lower[norm.lower()][0]
        if match is None:
            cands = by_base.get(norm.rsplit("/", 1)[-1], [])
            if len(cands) == 1:
                match = cands[0]
            elif len(cands) > 1:
                err(line_no, "image_path", f"'{path}' is ambiguous: the filename exists in {len(cands)} folders. Use the full path from the archive.")
                continue
        if match is None:
            err(line_no, "image_path", f"'{path}' was not found in the uploaded archive.")
            continue
        if match in seen:
            err(line_no, "image_path", f"Duplicate row for image '{match}'.")
            continue
        seen.add(match)

        raw_type = rec.get("ood_type", "").lower().replace("-", "_").replace(" ", "_")
        if not raw_type:
            err(line_no, "ood_type", f"ood_type is required (one of: {', '.join(OOD_TYPES)}). Blank values are never assumed.")
            continue
        ood_type = _ALIASES.get(raw_type)
        if ood_type is None:
            err(line_no, "ood_type", f"Unknown ood_type '{rec['ood_type']}'. Allowed: {', '.join(OOD_TYPES)}.")
            continue

        sp_raw, cond_raw = rec.get("species_label", ""), rec.get("condition_label", "")
        species = condition = None
        if ood_type in ("known", "unknown_condition"):
            if not sp_raw:
                err(line_no, "species_label", f"species_label is required when ood_type is '{ood_type}'.")
            else:
                species = sp_lower.get(sp_raw.lower())
                if species is None:
                    err(line_no, "species_label", f"Unknown species '{sp_raw}'.{_suggest(sp_raw, species_labels)}")
        if ood_type == "known":
            if not cond_raw:
                err(line_no, "condition_label", "condition_label is required when ood_type is 'known'.")
            else:
                condition = cond_lower.get(cond_raw.lower())
                if condition is None:
                    err(line_no, "condition_label",
                        f"Unknown condition '{cond_raw}'. Use the joint label format 'Crop{CROP_COND_SEP}Condition'.{_suggest(cond_raw, condition_labels)}")
                elif species and condition.split(CROP_COND_SEP, 1)[0] != species:
                    err(line_no, "condition_label",
                        f"Inconsistent labels: condition '{condition}' belongs to crop '{condition.split(CROP_COND_SEP, 1)[0]}', but species_label is '{species}'.")
        elif ood_type == "unknown_condition":
            if cond_raw:
                err(line_no, "condition_label", "condition_label must be empty when ood_type is 'unknown_condition'.")
        elif ood_type == "unknown_species":
            if sp_raw or cond_raw:
                err(line_no, "species_label", "species_label and condition_label must be empty when ood_type is 'unknown_species'.")
        if len(errors) == before:
            rows[match] = {"ood_type": ood_type, "species_label": species, "condition_label": condition}

    if n_rows == 0:
        err(None, None, "The CSV contains no data rows.")
    counts = dict(Counter(r["ood_type"] for r in rows.values()))
    unlabelled = len(zip_paths) - len(seen)
    if unlabelled:
        warnings.append(f"{unlabelled} image(s) in the archive have no row in the CSV. They are excluded from evaluation metrics (not treated as negatives).")
    return {"valid": not errors, "errors": errors, "warnings": warnings, "rows": rows, "counts": counts,
            "unlabelled_images": unlabelled, "n_rows": n_rows, "n_errors": len(errors)}


# ---------------------------------------------------------------- metrics
def _downsample(xs: np.ndarray, ys: np.ndarray, n: int = 200) -> list[list[float]]:
    if len(xs) > n:
        idx = np.unique(np.linspace(0, len(xs) - 1, n).astype(int))
        xs, ys = xs[idx], ys[idx]
    return [[round(float(a), 5), round(float(b), 5)] for a, b in zip(xs, ys)]


def fpr_at_tpr(y_true: np.ndarray, scores: np.ndarray, target_tpr: float) -> float:
    fpr, tpr, _ = roc_curve(y_true, scores)
    i = int(np.searchsorted(tpr, target_tpr, side="left"))
    return float(fpr[min(i, len(fpr) - 1)])


def ood_metrics(scores, is_unknown, rejected, threshold: float, known_name: str, unknown_name: str) -> dict[str, Any]:
    scores = np.asarray(scores, dtype=float)
    y = np.asarray(is_unknown, dtype=int)
    rej = np.asarray(rejected, dtype=bool)
    n_unk, n_known = int(y.sum()), int((1 - y).sum())
    out: dict[str, Any] = {"n_known": n_known, "n_unknown": n_unk, "known_label": known_name,
                           "unknown_label": unknown_name, "threshold": threshold,
                           "score_direction": "larger = more OOD-like; unknown is the positive class"}
    notes = []
    if n_known:
        out["known_rejection_rate"] = float(rej[y == 0].mean())
        out["known_acceptance_rate"] = 1.0 - out["known_rejection_rate"]
    else:
        notes.append(f"No {known_name} samples: known rejection/acceptance rates and ranking metrics cannot be computed.")
    if n_unk:
        out["unknown_rejection_rate"] = float(rej[y == 1].mean())
    else:
        notes.append(f"No {unknown_name} samples: unknown rejection rate and ranking metrics cannot be computed.")
    if n_known and n_unk:
        out["auroc"] = float(roc_auc_score(y, scores))
        out["aupr"] = float(average_precision_score(y, scores))
        out["fpr_at_tpr90"] = fpr_at_tpr(y, scores, 0.90)
        out["fpr_at_tpr95"] = fpr_at_tpr(y, scores, 0.95)
        fpr, tpr, _ = roc_curve(y, scores)
        out["roc_curve"] = _downsample(fpr, tpr)
        prec, rec, _ = precision_recall_curve(y, scores)
        out["pr_curve"] = _downsample(rec, prec)
        out["unknown_prevalence"] = n_unk / (n_unk + n_known)
        if min(n_known, n_unk) < 10:
            notes.append("Very few samples in one group (<10): ranking metrics are unstable.")
    # histograms (shared bins) for known vs unknown score distributions
    if len(scores):
        lo, hi = float(scores.min()), float(scores.max())
        if hi - lo < 1e-9:
            hi = lo + 1e-6
        edges = np.linspace(lo, hi, 26)
        out["histogram"] = {
            "edges": [round(float(e), 5) for e in edges],
            "known": np.histogram(scores[y == 0], bins=edges)[0].tolist(),
            "unknown": np.histogram(scores[y == 1], bins=edges)[0].tolist(),
        }
    out["notes"] = notes
    out["available"] = bool(n_known and n_unk)
    return out


def classification_metrics(y_true: list[str], y_pred: list[str], label_order: list[str]) -> dict[str, Any]:
    present = set(y_true) | set(y_pred)
    labels = [l for l in label_order if l in present]
    p, r, f1, sup = precision_recall_fscore_support(y_true, y_pred, labels=labels, zero_division=0)
    _, _, wf1, _ = precision_recall_fscore_support(y_true, y_pred, labels=labels, average="weighted", zero_division=0)
    cm = confusion_matrix(y_true, y_pred, labels=labels)
    acc = float(np.mean(np.array(y_true) == np.array(y_pred)))
    return {
        "n": len(y_true),
        "accuracy": acc,
        # recall averaged over the classes that occur in the ground truth
        "balanced_accuracy": float(balanced_accuracy_score(y_true, y_pred)),
        "macro_precision": float(np.mean(p)), "macro_recall": float(np.mean(r)), "macro_f1": float(np.mean(f1)),
        "weighted_f1": float(wf1),
        "per_class": [{"label": l, "precision": float(p[i]), "recall": float(r[i]), "f1": float(f1[i]),
                       "support": int(sup[i])} for i, l in enumerate(labels)],
        "confusion_matrix": {"labels": labels, "matrix": cm.tolist()},
        "averaging_note": "Macro metrics average over classes present in ground truth or predictions of this subset.",
    }


def compute_evaluation(records: list[dict], gt_by_index: dict[int, dict], species_labels: list[str],
                       condition_labels: list[str], species_threshold: float, condition_threshold: float) -> dict[str, Any]:
    """records: per-image result dicts (flat form). gt_by_index: record index -> ground truth."""
    unavailable: list[dict] = []
    notes = [
        "Classification metrics use only images the model ACCEPTED (selective classification); "
        "inference.py withholds predictions for rejected images. Coverage and rejection-as-error accuracy are reported alongside.",
        "Condition OOD scores exist only for images whose species gate ACCEPTED the image; "
        "inference.py does not compute the condition score after a species rejection.",
    ]
    ok = [(i, r) for i, r in enumerate(records) if r.get("status") == "ok" and i in gt_by_index]
    scope = {
        "labelled_images": len(gt_by_index),
        "labelled_and_processed": len(ok),
        "labelled_but_failed": len([1 for i in gt_by_index if i < len(records) and records[i].get("status") != "ok"]),
        "by_ood_type": dict(Counter(gt_by_index[i]["ood_type"] for i, _ in ok)),
    }
    out: dict[str, Any] = {"scope": scope, "notes": notes, "unavailable": unavailable}

    # ---- species classification: known-species rows (known + unknown_condition) ----
    sp_rows = [(i, r) for i, r in ok if gt_by_index[i]["ood_type"] in ("known", "unknown_condition")]
    acc_rows = [(i, r) for i, r in sp_rows if r.get("species_prediction") is not None]
    if acc_rows:
        m = classification_metrics([gt_by_index[i]["species_label"] for i, _ in acc_rows],
                                   [r["species_prediction"] for _, r in acc_rows], species_labels)
        m["eligible_subset"] = "ood_type in {known, unknown_condition}, species gate accepted"
        m["n_eligible"] = len(sp_rows)
        m["coverage"] = len(acc_rows) / len(sp_rows)
        m["end_to_end_accuracy"] = float(np.mean([r.get("species_prediction") == gt_by_index[i]["species_label"]
                                                  for i, r in sp_rows]))
        m["end_to_end_note"] = "Rejected images count as incorrect."
        out["species_classification"] = {"available": True, **m}
    else:
        out["species_classification"] = {"available": False}
        unavailable.append({"metric": "Species classification metrics",
                            "reason": "No labelled known-species images were accepted by the species gate."})

    # ---- condition classification: 'known' rows with an available condition prediction ----
    kn_rows = [(i, r) for i, r in ok if gt_by_index[i]["ood_type"] == "known"]
    c_rows = [(i, r) for i, r in kn_rows if r.get("condition_prediction") is not None]
    if c_rows:
        m = classification_metrics([gt_by_index[i]["condition_label"] for i, _ in c_rows],
                                   [r["condition_prediction"] for _, r in c_rows], condition_labels)
        m["eligible_subset"] = "ood_type = known, both species and condition gates accepted"
        m["n_eligible"] = len(kn_rows)
        m["coverage"] = len(c_rows) / len(kn_rows)
        m["end_to_end_accuracy"] = float(np.mean([r.get("condition_prediction") == gt_by_index[i]["condition_label"]
                                                  for i, r in kn_rows]))
        m["end_to_end_note"] = "Rejected images count as incorrect."
        out["condition_classification"] = {"available": True, **m}
    else:
        out["condition_classification"] = {"available": False}
        unavailable.append({"metric": "Condition classification metrics",
                            "reason": "No labelled 'known' images received an accepted condition prediction."})

    # ---- species OOD: known species vs unknown_species, raw energy score ----
    so = [(i, r) for i, r in ok if gt_by_index[i]["ood_type"] in ("known", "unknown_condition", "unknown_species")
          and r.get("species_ood_score") is not None]
    if so:
        out["species_ood"] = ood_metrics([r["species_ood_score"] for _, r in so],
                                         [gt_by_index[i]["ood_type"] == "unknown_species" for i, _ in so],
                                         [r["species_rejected"] for _, r in so], species_threshold,
                                         "known-species", "unknown-species")
        out["species_ood"]["score_name"] = "Energy = -logsumexp(species logits)"
    else:
        out["species_ood"] = {"available": False}
    if not out["species_ood"].get("available"):
        unavailable.append({"metric": "Species OOD AUROC / AUPR / FPR@TPR",
                            "reason": "; ".join(out["species_ood"].get("notes", [])) or "No labelled samples."})

    # ---- condition OOD: known vs unknown_condition, only where a condition score exists ----
    co_all = [(i, r) for i, r in ok if gt_by_index[i]["ood_type"] in ("known", "unknown_condition")]
    co = [(i, r) for i, r in co_all if r.get("condition_ood_score") is not None]
    if co:
        out["condition_ood"] = ood_metrics([r["condition_ood_score"] for _, r in co],
                                           [gt_by_index[i]["ood_type"] == "unknown_condition" for i, _ in co],
                                           [r["condition_rejected"] for _, r in co], condition_threshold,
                                           "known-condition", "unknown-condition")
        out["condition_ood"]["score_name"] = "1 - max cosine similarity to 19 condition prototypes"
        out["condition_ood"]["n_excluded_species_rejected"] = len(co_all) - len(co)
    else:
        out["condition_ood"] = {"available": False, "n_excluded_species_rejected": len(co_all)}
    if not out["condition_ood"].get("available"):
        unavailable.append({"metric": "Condition OOD AUROC / AUPR / FPR@TPR",
                            "reason": "; ".join(out["condition_ood"].get("notes", [])) or "No labelled samples with a condition score."})
    if scope["by_ood_type"].get("ambiguous"):
        notes.append(f"{scope['by_ood_type']['ambiguous']} ambiguous/unsupported image(s) were excluded from all metrics.")
    return out
