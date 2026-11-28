
import json
import os
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from PIL import Image
from torchvision.models import efficientnet_b0
from torchvision import transforms


class MultiTaskEfficientNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.backbone = efficientnet_b0(weights=None)
        self.backbone.classifier = nn.Identity()
        self.species_head = nn.Linear(1280, 11)
        self.condition_head = nn.Linear(1280, 31)

    def forward(self, x):
        features = self.backbone(x)
        return (
            self.species_head(features),
            self.condition_head(features),
            features
        )


class CropConditionPredictor:
    def __init__(self, artifact_dir, device=None):
        self.artifact_dir = artifact_dir
        self.device = torch.device(
            device or ("cuda" if torch.cuda.is_available() else "cpu")
        )

        with open(os.path.join(artifact_dir, "ood_config.json")) as f:
            self.config = json.load(f)

        with open(os.path.join(artifact_dir, "class_mappings.json")) as f:
            mappings = json.load(f)

        self.species_to_idx = mappings["species_to_idx"]
        self.condition_to_idx = mappings["condition_to_idx"]

        self.idx_to_species = {
            int(v): k for k, v in self.species_to_idx.items()
        }
        self.idx_to_condition = {
            int(v): k for k, v in self.condition_to_idx.items()
        }

        self.species_threshold = float(
            self.config["species"]["threshold"]
        )
        self.condition_threshold = float(
            self.config["condition"]["threshold"]
        )

        prototypes = np.load(
            os.path.join(artifact_dir, "ood_prototypes.npz")
        )

        self.condition_prototype_ids = torch.tensor(
            prototypes["condition_class_ids"],
            dtype=torch.long,
            device=self.device
        )
        self.condition_prototypes = F.normalize(
            torch.tensor(
                prototypes["condition_prototypes"],
                dtype=torch.float32,
                device=self.device
            ),
            p=2,
            dim=1
        )

        self.model = MultiTaskEfficientNet()
        state = torch.load(
            os.path.join(artifact_dir, "candidate_a_model_state.pth"),
            map_location=self.device,
            weights_only=True
        )
        self.model.load_state_dict(state)
        self.model.to(self.device)
        self.model.eval()

        self.transform = transforms.Compose([
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Normalize(
                mean=[0.485, 0.456, 0.406],
                std=[0.229, 0.224, 0.225]
            )
        ])

    @torch.inference_mode()
    def predict(self, image):
        if isinstance(image, (str, os.PathLike)):
            image = Image.open(image)

        image = image.convert("RGB")
        x = self.transform(image).unsqueeze(0).to(self.device)

        species_logits, condition_logits, features = self.model(x)

        # Species OOD: higher negative log-sum-exp means more OOD
        species_energy = -torch.logsumexp(species_logits, dim=1).item()
        species_probs = torch.softmax(species_logits, dim=1)[0]
        species_idx = int(species_logits.argmax(dim=1).item())

        species_rejected = species_energy > self.species_threshold

        result = {
            "species_rejected": bool(species_rejected),
            "species_ood_score": float(species_energy),
            "species_threshold": self.species_threshold,
            "species_prediction": None,
            "species_confidence": None,
            "condition_rejected": None,
            "condition_ood_score": None,
            "condition_threshold": self.condition_threshold,
            "condition_prediction": None,
            "condition_confidence": None,
            "status": None
        }

        if species_rejected:
            result["status"] = "unknown_species"
            return result

        species_name = self.idx_to_species[species_idx]
        result["species_prediction"] = species_name
        result["species_confidence"] = float(species_probs[species_idx].item())

        # Condition head predicts a joint crop-condition class.
        # The OOD score is distance to the nearest of the 19 calibrated
        # PlantDoc condition prototypes.
        feature = F.normalize(features, p=2, dim=1)
        similarities = feature @ self.condition_prototypes.T
        condition_distance = (
            1.0 - similarities.max(dim=1).values
        ).item()

        condition_rejected = (
            condition_distance > self.condition_threshold
        )

        result["condition_rejected"] = bool(condition_rejected)
        result["condition_ood_score"] = float(condition_distance)

        if condition_rejected:
            result["status"] = "known_species_unknown_condition"
            return result

        condition_probs = torch.softmax(condition_logits, dim=1)[0]
        condition_idx = int(condition_logits.argmax(dim=1).item())
        joint_label = self.idx_to_condition[condition_idx]

        crop_name, disease_name = joint_label.split("|||", 1)

        result["condition_prediction"] = {
            "class_id": condition_idx,
            "crop": crop_name,
            "condition": disease_name,
            "joint_label": joint_label
        }
        result["condition_confidence"] = float(
            condition_probs[condition_idx].item()
        )

        result["crop_consistent"] = (
            crop_name == species_name
        )
        result["status"] = "prediction_available"

        return result
