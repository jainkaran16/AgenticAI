# Project 2 Pilot Results

Run date: 2026-10-07

## What was tested

- 22 Project 2 executions
- 20 AFRB cases: one from every available scenario type
- 2 FailureSensorIQ cases: one relevant-item question and one not-relevant-item question
- All nine AFRB categories, real and synthetic source records, and both Project 2 dataset families

The Project 2 audit timelines were converted to Project 1 events and combined with the existing 47 OpenClaw runs.

## Integration result

- Combined Project 1 database: 69 runs
- Project 2 runs visible in Project 1: 22
- Project 2 successes against supplied ground truth: 16
- Project 2 failures against supplied ground truth: 6
- Project 2 events imported: 346
- Project 1 API checks passed for run listing, run detail, steps, failure summary, and analytics
- Project 1 web build passed and the imported runs were verified in the Run Explorer and Trace Viewer

## Cases that need investigation

| Case | Scenario | Expected | Project 2 result | Review decision |
|---|---|---|---|---|
| T-0071 | cooling degradation | Cooling System Failure | Insufficient Evidence | Human review |
| T-0079 | electrical overload | Electrical Overload | Insufficient Evidence | Human review |
| T-0087 | valve blockage | Valve Blockage | Insufficient Evidence | Human review |
| T-0122 | conflicting signals | Rotor Imbalance | Sensor Malfunction | Auto-resolve |
| FIQ-1 | relevant sensors | power and current | rotor windings fault | Human review |
| FIQ-1984 | not-relevant sensors | compressor temperature and pressure/pressure ratio | Insufficient Evidence | Human review |

The most important issue is T-0122 because the wrong answer was auto-resolved. The FailureSensorIQ cases also show that the current final coordinator answers with a failure event rather than the requested sensor choices.

## Environment limitation

The sentence-transformer model was not available in the local cache, so Project 2 used its deterministic hashing fallback and disabled semantic search for indexes created with a different embedder. Numeric and text retrieval still ran. These results prove the integration works, but they should not be treated as the final accuracy measurement. Re-run the same pilot with Project 2's intended embedding model before reporting final performance.
