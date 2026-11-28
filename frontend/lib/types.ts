export type JobStatus = "queued" | "running" | "completed" | "cancelled" | "failed";
export interface Job {
  id: string; type: "single" | "batch"; name: string; created_at: string; started_at: string | null; finished_at: string | null;
  status: JobStatus; total: number; processed: number; succeeded: number; failed: number; accepted: number; rejected: number;
  species_ood: number; condition_ood: number; has_ground_truth: boolean;
  evaluation_status: "not_requested" | "pending" | "computed" | "failed"; error: string | null;
  progress_pct?: number; estimated_seconds?: number; cancel_requested?: boolean;
}
export interface RawResult {
  species_rejected: boolean; species_ood_score: number; species_threshold: number; species_prediction: string | null;
  species_confidence: number | null; condition_rejected: boolean | null; condition_ood_score: number | null;
  condition_threshold: number; condition_prediction: { class_id: number; crop: string; condition: string; joint_label: string } | null;
  condition_confidence: number | null; crop_consistent?: boolean; status: string;
}
export interface GroundTruth { ood_type: string; species_label: string | null; condition_label: string | null }
export interface ResultRow {
  index: number; path: string; filename: string; status: "ok" | "failed"; error: string | null;
  width: number | null; height: number | null; size_bytes: number | null; thumb: boolean;
  species_prediction: string | null; species_confidence: number | null; species_ood_score: number | null;
  species_threshold?: number | null; species_rejected: boolean | null; species_decision: "accepted" | "rejected" | null;
  condition_prediction: string | null; condition_crop?: string | null; condition_name?: string | null;
  condition_confidence: number | null; condition_ood_score: number | null; condition_threshold?: number | null;
  condition_rejected: boolean | null; condition_decision: "accepted" | "rejected" | "not_evaluated" | null;
  crop_consistent: boolean | null; overall_status: string; processing_ms: number | null;
  raw?: RawResult | null; ground_truth?: GroundTruth;
}
export interface ResultsPage {
  job: Job; total_filtered: number; page: number; page_size: number; items: ResultRow[];
  facets: { species: string[]; conditions: string[]; statuses: string[] };
}
export interface Dist { name: string; value: number }
export interface Hist { threshold: number | null; bins: { start: number; end: number; count: number }[] }
export interface Statistics {
  total_images: number; processed_ok: number; failed: number; accepted: number; rejected: number;
  species_ood_detections: number; condition_ood_detections: number; avg_processing_ms: number | null;
  status_distribution: Dist[]; species_distribution: Dist[]; condition_distribution: Dist[];
  species_score_histogram: Hist | null; condition_score_histogram: Hist | null; note: string;
}
export interface Stats {
  total_jobs: number; total_images: number; failed_images: number; accepted: number; rejected: number;
  species_ood: number; condition_ood: number; recent: Job[]; activity: { date: string; images: number }[];
}
export interface ConditionClass { class_id: number; joint_label: string; crop: string; condition: string; has_prototype: boolean }
export interface ModelInfo {
  model_name: string; model_version: string; architecture: string; backbone: string; input_size: number[];
  preprocessing: { color: string; resize: number[]; mean: number[]; std: number[] };
  species_classes: string[]; condition_classes: ConditionClass[]; condition_prototype_count: number; device: string;
  ood: { species: Record<string, any>; condition: Record<string, any> };
  evaluation_summary: any;
  limits: Record<string, number>;
  ground_truth_format: { columns: string[]; ood_types: Record<string, string>; condition_label_format: string };
}
export interface Inspection {
  upload_id: string; filename: string; size_bytes: number; valid_images: number; invalid_images: number; total_entries: number;
  total_uncompressed_bytes: number; ignored: { non_image: number; hidden_or_system: number; unsupported_image_format: number };
  invalid_samples: { path: string; reason: string }[]; image_samples: string[]; estimated_seconds: number; estimate_note: string;
}
export interface GtValidation {
  valid: boolean; errors: { row: number | null; field: string | null; message: string }[]; warnings: string[];
  counts: Record<string, number>; unlabelled_images: number; n_rows: number; n_errors?: number;
}
export interface OodMetrics {
  available: boolean; n_known?: number; n_unknown?: number; known_label?: string; unknown_label?: string; threshold?: number;
  auroc?: number; aupr?: number; fpr_at_tpr90?: number; fpr_at_tpr95?: number; known_rejection_rate?: number;
  known_acceptance_rate?: number; unknown_rejection_rate?: number; roc_curve?: number[][]; pr_curve?: number[][];
  histogram?: { edges: number[]; known: number[]; unknown: number[] }; notes?: string[]; score_name?: string;
  n_excluded_species_rejected?: number; unknown_prevalence?: number;
}
export interface ClsMetrics {
  available: boolean; n?: number; n_eligible?: number; coverage?: number; eligible_subset?: string; accuracy?: number;
  balanced_accuracy?: number; macro_precision?: number; macro_recall?: number; macro_f1?: number; weighted_f1?: number;
  end_to_end_accuracy?: number; end_to_end_note?: string;
  per_class?: { label: string; precision: number; recall: number; f1: number; support: number }[];
  confusion_matrix?: { labels: string[]; matrix: number[][] };
}
export interface EvalMetrics {
  scope: { labelled_images: number; labelled_and_processed: number; labelled_but_failed: number; by_ood_type: Record<string, number> };
  notes: string[]; unavailable: { metric: string; reason: string }[];
  species_classification: ClsMetrics; condition_classification: ClsMetrics; species_ood: OodMetrics; condition_ood: OodMetrics;
}
