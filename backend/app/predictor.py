"""Thin wrapper around the supplied, unmodified ``inference.py``.

The file is loaded by path so its generic module name cannot collide with anything else. No
prediction, threshold or rejection logic lives here: ``record_from_raw`` only reshapes the
dict returned by ``CropConditionPredictor.predict`` for the API.
"""
from __future__ import annotations

import importlib.util
import json
import threading
import time
from pathlib import Path
from typing import Any

from PIL import Image

from .config import Settings

CROP_COND_SEP = "|||"


def _load_inference_module(model_dir: Path):
    path = model_dir / "inference.py"
    if not path.exists():
        raise FileNotFoundError(f"inference.py not found in {model_dir}")
    spec = importlib.util.spec_from_file_location("agri_model_inference", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class PredictorService:
    def __init__(self, settings: Settings):
        import torch

        if settings.torch_threads > 0:
            torch.set_num_threads(settings.torch_threads)
        self.settings = settings
        self.model_dir = Path(settings.model_dir)
        module = _load_inference_module(self.model_dir)
        self.predictor = module.CropConditionPredictor(str(self.model_dir), device=settings.device)
        self._lock = threading.Lock()  # one forward pass at a time

        def _read(name: str) -> dict:
            with open(self.model_dir / name) as f:
                return json.load(f)

        self.ood_config = _read("ood_config.json")
        self.mappings = _read("class_mappings.json")
        self.evaluation_summary = _read("evaluation_summary.json")
        self.species_to_idx: dict[str, int] = self.mappings["species_to_idx"]
        self.condition_to_idx: dict[str, int] = self.mappings["condition_to_idx"]
        self.species_labels = [k for k, _ in sorted(self.species_to_idx.items(), key=lambda kv: kv[1])]
        self.condition_labels = [k for k, _ in sorted(self.condition_to_idx.items(), key=lambda kv: kv[1])]
        self.prototype_class_ids: list[int] = list(self.ood_config["condition"]["prototype_class_ids"])
        # EMA of per-image inference time, used only for the rough workload estimate.
        self.avg_ms: float = 150.0

    # ------------------------------------------------------------------
    def predict(self, image: Image.Image) -> tuple[dict[str, Any], float]:
        with self._lock:
            t0 = time.perf_counter()
            raw = self.predictor.predict(image)
            ms = (time.perf_counter() - t0) * 1000.0
        self.avg_ms = 0.9 * self.avg_ms + 0.1 * ms
        return raw, ms

    def info(self) -> dict[str, Any]:
        cfg = self.ood_config
        return {
            "model_name": "EfficientNet-B0 Multitask",
            "model_version": "Candidate A",
            "architecture": cfg["model"]["architecture"],
            "backbone": cfg["model"]["backbone"],
            "input_size": cfg["model"]["input_size"],
            "preprocessing": {
                "color": "RGB",
                "resize": [224, 224],
                "mean": [0.485, 0.456, 0.406],
                "std": [0.229, 0.224, 0.225],
            },
            "species_classes": self.species_labels,
            "condition_classes": [
                {
                    "class_id": self.condition_to_idx[label],
                    "joint_label": label,
                    "crop": label.split(CROP_COND_SEP, 1)[0],
                    "condition": label.split(CROP_COND_SEP, 1)[1],
                    "has_prototype": self.condition_to_idx[label] in self.prototype_class_ids,
                }
                for label in self.condition_labels
            ],
            "ood": {
                "species": cfg["species"],
                "condition": cfg["condition"],
            },
            "condition_prototype_count": len(self.prototype_class_ids),
            "evaluation_summary": self.evaluation_summary,
            "device": str(self.predictor.device),
        }


def record_from_raw(raw: dict[str, Any], ms: float | None) -> dict[str, Any]:
    """Flatten the predictor's dict. Decisions are read from the model's own flags."""
    cp = raw.get("condition_prediction")
    sr, cr = raw.get("species_rejected"), raw.get("condition_rejected")
    return {
        "species_prediction": raw.get("species_prediction"),
        "species_confidence": raw.get("species_confidence"),
        "species_ood_score": raw.get("species_ood_score"),
        "species_threshold": raw.get("species_threshold"),
        "species_rejected": sr,
        "species_decision": None if sr is None else ("rejected" if sr else "accepted"),
        "condition_prediction": cp["joint_label"] if cp else None,
        "condition_crop": cp["crop"] if cp else None,
        "condition_name": cp["condition"] if cp else None,
        "condition_class_id": cp["class_id"] if cp else None,
        "condition_confidence": raw.get("condition_confidence"),
        "condition_ood_score": raw.get("condition_ood_score"),
        "condition_threshold": raw.get("condition_threshold"),
        "condition_rejected": cr,
        # "not_evaluated": the condition gate never ran because the species gate rejected first.
        "condition_decision": "not_evaluated" if cr is None else ("rejected" if cr else "accepted"),
        "crop_consistent": raw.get("crop_consistent"),
        "overall_status": raw.get("status"),
        "processing_ms": None if ms is None else round(ms, 2),
        "raw": raw,
    }
