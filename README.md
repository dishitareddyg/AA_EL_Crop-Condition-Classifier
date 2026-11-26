# Hierarchical Crop and Disease Recognition with Calibrated Open-Set Rejection

## Project overview

This research project investigates crop-species and plant-condition recognition
under an open-set setting. The system predicts known crop species and
species-condition combinations while attempting to reject unfamiliar species
and withheld disease classes.

The initial baseline uses a shared EfficientNet-B0 backbone with two
classification heads:

1. **Species head:** 11 known crop species.
2. **Condition head:** 31 known species-condition combinations.

The two heads are independently trained classification heads. They are not
a strictly conditional hierarchy.

## Research objectives

- Recognize known crop species.
- Classify known crop-condition combinations.
- Detect unknown crop species.
- Reject disease conditions withheld from classifier training.
- Evaluate the effect of a shift from controlled PlantVillage images to
  field-oriented PlantDoc images.

## Model architecture

- Backbone: EfficientNet-B0, ImageNet pretrained.
- Shared feature dimension: 1280.
- Species classifier: 11 outputs.
- Condition classifier: 31 outputs.
- Dropout: 0.2.
- Optimizer: AdamW.
- Loss: weighted cross-entropy for both heads.
- Training precision: FP16 mixed precision.
- Input resolution: 224 x 224.
- Training seed: 42.

## Dataset and experimental protocol

### PlantVillage

The primary dataset is PlantVillage, loaded from the
`mohanty/PlantVillage` Hugging Face dataset.

- Total source images: 54,305.
- Images included in the experiment: 53,934.
- Excluded low-support Raspberry images: 371.
- Split strategy: group-aware using leaf identifiers.
- Known species: 11.
- Unknown species: Blueberry and Soybean.
- Withheld disease classes: 4.

Known species-condition classes were divided into training, validation,
and test partitions using a 70/15/remainder group-target split.
Unknown species and withheld disease classes were excluded from training
and divided between validation and test.

The split seed is 42. The saved manifests and audit files document the
actual image and group allocations.

### PlantDoc

PlantDoc is used as an external field-domain evaluation dataset.

- Original test images: 236.
- Included in the primary external evaluation: 224.
- Ambiguous images excluded: 12.
- Included labels: 167 known conditions, 31 unknown diseases,
  and 26 unknown species.

The external test evaluation uses the original PlantVillage-trained
checkpoint and the previously frozen PlantVillage calibration thresholds.
No PlantDoc test data was used to train the baseline or tune its thresholds.

## Open-set recognition

Four scoring methods were evaluated:

- Maximum Softmax Probability (MSP)
- Energy score
- Prototype distance
- Hybrid energy-prototype score

Energy was selected for both species-level and condition-level rejection
based on validation AUROC/AUPR.

The rejection thresholds were calibrated using the 95th percentile of
known validation OOD scores and frozen before final test evaluation.

The score convention is that higher scores indicate greater OOD likelihood.

## Baseline results

### PlantVillage final test

Known-class classification was evaluated on the 6,620 known-condition
test images.

| Metric | Result |
|---|---:|
| Species accuracy | 99.92% |
| Species macro F1 | 99.87% |
| Condition accuracy | 99.79% |
| Condition macro F1 | 99.80% |

Open-set evaluation:

| Metric | Species rejection | Condition rejection |
|---|---:|---:|
| AUROC | 97.71% | 84.41% |
| AUPR | 93.50% | 66.25% |
| FPR95 | 8.37% | 70.60% |
| Known acceptance | 94.69% | 94.59% |
| OOD detection at frozen threshold | 90.13% | 52.37% |

### PlantDoc external evaluation

| Metric | Species evaluation | Condition evaluation |
|---|---:|---:|
| AUROC | 64.30% | 44.12% |
| AUPR | 17.93% | 20.33% |
| FPR95 | 78.28% | 100.00% |
| Known acceptance | 12.12% | 2.99% |
| OOD detection at frozen threshold | 100.00% | 93.55% |

Closed-set classification on the 167 known-condition PlantDoc images:

| Metric | Result |
|---|---:|
| Species accuracy | 38.32% |
| Species macro F1 | 34.38% |
| Condition accuracy | 18.56% |
| Condition macro F1 | 10.95% |

## Interpretation and limitations

The baseline performs strongly on the controlled PlantVillage test set,
but its performance deteriorates substantially on PlantDoc.

In particular:

- Unknown-species rejection is stronger than unknown-disease rejection
  on PlantVillage.
- The frozen PlantVillage thresholds reject many known PlantDoc images.
- PlantDoc results indicate a substantial domain-generalization problem.
- High closed-set accuracy on PlantVillage does not establish reliable
  open-set recognition in field conditions.
- PlantDoc's external test set is relatively small, so its results should
  be interpreted with appropriate caution.
- The two independent classification heads can produce inconsistent
  species and condition predictions.

These limitations motivate further domain adaptation and calibration
experiments. The original baseline checkpoint and frozen evaluation
artifacts must remain unchanged for fair comparison.

## Repository structure

```text
.
├── configs/                 # Model, training, label and OOD configurations
├── data/
│   └── manifests/           # Dataset partitions and image manifests
├── logs/                    # Training history
├── models/                  # Best baseline checkpoint
└── results/
    ├── dataset_audit/       # Dataset and split audits
    ├── figures/             # Confusion matrices and diagnostic plots
    └── metrics/             # Classification, OOD and external evaluation
```

Raw datasets, Hugging Face caches, and large intermediate feature/logit
arrays are intentionally not included in this Git repository.

## Reproducibility notes

The repository contains the baseline checkpoint, configurations,
manifests, audit reports, metrics, and figures.

The original Kaggle notebook and exact execution environment should also
be preserved separately to make the full pipeline reproducible. Dataset
access and applicable dataset licenses must be checked independently.

The checkpoint was selected using validation loss. OOD thresholds were
calibrated on validation data and frozen before final test evaluation.

## Planned next experiments

1. PlantDoc-domain calibration using only a held-out portion of PlantDoc
   training data.
2. Supervised domain adaptation using eligible PlantDoc training images.
3. Re-evaluation using the untouched PlantDoc external test set.
4. Comparison against the unchanged PlantVillage baseline.

All improvements will be stored separately from the baseline checkpoint
and its frozen evaluation results.
