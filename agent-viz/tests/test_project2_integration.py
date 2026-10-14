from __future__ import annotations

import importlib.util
import json
import unittest
from pathlib import Path


SCRIPT_PATH = Path(__file__).resolve().parents[1] / "scripts" / "integrate_project2.py"
SPEC = importlib.util.spec_from_file_location("integrate_project2", SCRIPT_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(MODULE)


class Project2IntegrationTests(unittest.TestCase):
    def test_selects_each_scenario(self) -> None:
        rows = [
            {"case_id": "T-2", "scenario": "beta", "source_type": "real"},
            {"case_id": "T-1", "scenario": "alpha", "source_type": "synthetic"},
            {"case_id": "T-3", "scenario": "alpha", "source_type": "synthetic"},
        ]
        selected = MODULE.select_afrb_cases(rows)
        self.assertEqual([row["scenario"] for row in selected], ["alpha", "beta"])
        self.assertEqual([row["data_mode"] for row in selected], ["synthetic", "real"])

    def test_converts_timeline_and_ground_truth(self) -> None:
        case = {
            "case_id": "T-1",
            "dataset_type": "afrb",
            "data_mode": "synthetic",
            "source_type": "synthetic",
            "category": "clear_fault",
            "scenario": "bearing_degradation",
            "question": "diagnose",
            "expected_failure_mode": "Bearing Wear",
            "acceptable_labels": json.dumps(["Bearing Wear"]),
        }
        response = {
            "harness": {
                "run_id": "abc",
                "predicted_label": "Bearing Wear",
                "review_decision": "AUTO_RESOLVE",
                "confidence": {"confidence": 0.9},
                "agents": {},
                "timeline": [
                    {"stage": "query_prep", "action": "prepare_query", "reason": "ok", "status": "ok",
                     "timestamp": 1.0, "duration_ms": 2.0, "evidence_used": [], "retrieval_count": 0}
                ],
            }
        }
        events, summary = MODULE.response_to_events(case, response)
        self.assertTrue(summary["correct"])
        self.assertEqual(events[-1]["event_type"], "final_outcome")
        self.assertEqual(events[-1]["payload"]["outcome"], "success")
        self.assertIn("industrial_diagnostic", events[0]["tags"])


if __name__ == "__main__":
    unittest.main()
