# Crop and Condition Recognition — Candidate A

## Model overview
- Multi-task EfficientNet-B0.
- 11 crop-species classes.
- 31 joint crop-condition classes.
- Species OOD: Energy score.
- Condition OOD: prototype distance.

## Files
- candidate_a_model_state.pth: trained weights.
- ood_prototypes.npz: 10 species and 19 condition prototypes.
- ood_config.json: thresholds and OOD configuration.
- class_mappings.json: class-index mappings.
- inference.py: standalone inference module.
- evaluation_summary.json: evaluation results.
- requirements.txt: dependencies.

## Input preprocessing
- RGB image, resized to 224x224.
- ImageNet mean: [0.485, 0.456, 0.406].
- ImageNet std: [0.229, 0.224, 0.225].

## Usage
```python
from inference import CropConditionPredictor
predictor = CropConditionPredictor('deployment', device='cpu')
result = predictor.predict('path/to/leaf_image.jpg')
print(result)
```

## Rejection thresholds
- Species Energy: reject if -logsumexp(logits) > -1.7346755266.
- Condition distance: reject if 1 - max cosine similarity > 0.4857742488.
- Condition prototypes cover 19 of 31 output classes.

## Evaluation limitations
- PlantDoc adaptation used a frozen backbone and trainable heads.
- PlantDoc official test was held out from adaptation and calibration.
- PlantDoc test species OOD rejection: 10/26 unknown species.
- PlantDoc test condition OOD rejection: 0/31 unknown diseases.
- Condition OOD performance is weak and should not be considered reliable.
- Candidate A has lower PlantVillage closed-set accuracy than the original baseline.
- The two classification heads are independent; crop consistency is reported.
- This is a research candidate, not a validated diagnostic system.

## Reproducibility
- Standalone inference logits and features matched the notebook model exactly.
- Any model, preprocessing, prototype, or threshold change requires reevaluation.
