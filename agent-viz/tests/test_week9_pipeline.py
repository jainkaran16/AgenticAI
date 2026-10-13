from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
from types import SimpleNamespace

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from ingest_assetops import group_event_rows_by_run, infer_failure_family, normalize_failure_family  # noqa: E402


class Week9PipelineTests(unittest.TestCase):
    def test_failure_taxonomy_normalizes_source_specific_names(self) -> None:
        self.assertEqual(normalize_failure_family("verification_failed_to_correct"), "evidence_integration_failure")
        self.assertEqual(normalize_failure_family("timeout_failure"), "timeout")
        self.assertEqual(normalize_failure_family("new_vendor_specific_error"), "unclassified_agent_failure")

    def test_trace_signals_map_to_domain_independent_failure_family(self) -> None:
        step = SimpleNamespace(
            text="Tool request failed with 503 Service Unavailable",
            error_type="fetch_failed",
            tool_input=None,
            tool_output=None,
            status="error",
            error_flag=True,
            retry_count=0,
            event_type="tool_result",
        )
        self.assertEqual(infer_failure_family("fail", [step]), "http_server_error")
        self.assertIsNone(infer_failure_family("success", [step]))

    def test_canonical_jsonl_can_contain_multiple_runs(self) -> None:
        rows = [
            {"run_id": "run-a", "event_id": "a1", "event_type": "action", "payload": {}},
            {"run_id": "run-b", "event_id": "b1", "event_type": "action", "payload": {}},
            {"run_id": "run-a", "event_id": "a2", "event_type": "final_outcome", "payload": {}},
        ]
        groups = group_event_rows_by_run(rows)
        self.assertEqual([[row["event_id"] for row in group] for group in groups], [["a1", "a2"], ["b1"]])

    def test_warning_status_is_not_an_execution_error(self) -> None:
        from ingest_assetops import derive_from_event_rows

        rows = [
            {
                "run_id": "warning-run", "event_id": "e1", "event_type": "verification",
                "status": "warning", "agent_id": "verification", "payload": {"summary": "Needs review"},
            },
            {
                "run_id": "warning-run", "event_id": "e2", "event_type": "final_outcome",
                "status": "success", "agent_id": "coordinator",
                "payload": {"summary": "Completed", "outcome": "success"},
            },
        ]
        run, steps, _, _ = derive_from_event_rows(rows, "warning.jsonl", None)
        self.assertEqual(run.outcome, "success")
        self.assertFalse(steps[0].error_flag)
        self.assertEqual(steps[0].intended_next_action, "Completed")
        self.assertEqual(steps[-1].intended_next_action, "Run complete")

    def test_answer_assessment_is_separate_from_execution_outcome(self) -> None:
        from ingest_assetops import derive_from_event_rows

        rows = [
            {
                "run_id": "assessed-run", "event_id": "e1", "event_type": "action",
                "status": "success", "agent_id": "diagnostic_expert",
                "payload": {"summary": "Completed analysis", "action": "diagnostic_expert.analyze"},
            },
            {
                "run_id": "assessed-run", "event_id": "e2", "event_type": "final_outcome",
                "status": "success", "agent_id": "human_review_coordinator",
                "payload": {
                    "summary": "Diagnosis completed", "outcome": "success",
                    "predicted_label": "Rotor Imbalance", "reference_label": "Bearing Wear",
                    "answer_assessment": "reference_differs", "review_requested": True,
                    "reasoning_observations": ["retrieval_gap"],
                },
            },
        ]
        run, steps, _, annotations = derive_from_event_rows(rows, "assessment.jsonl", None)
        metadata = __import__("json").loads(run.metadata)

        self.assertEqual(run.outcome, "success")
        self.assertFalse(any(step.error_flag for step in steps))
        self.assertEqual(steps[0].inferred_intent, "diagnostic_expert.analyze")
        self.assertEqual(steps[0].intended_next_action, "Diagnosis completed")
        self.assertEqual(metadata["answer_assessment"], "reference_differs")
        self.assertEqual(metadata["reference_label"], "Bearing Wear")
        self.assertIn(("assessment", "reference_differs"), {(a.label_type, a.label) for a in annotations})
        self.assertIn(("observation", "retrieval_gap"), {(a.label_type, a.label) for a in annotations})

    def test_evidence_citations_resolve_across_steps_without_fabrication(self) -> None:
        import json
        con = duckdb.connect(str(self.db_path))
        try:
            run_id = con.execute("SELECT run_id FROM raw_events GROUP BY run_id HAVING count(*) >= 2 LIMIT 1").fetchone()[0]
            events = con.execute("SELECT event_id, payload FROM raw_events WHERE run_id = ? ORDER BY step_index LIMIT 2", [run_id]).fetchall()
            con.execute("UPDATE raw_events SET payload = ? WHERE run_id = ? AND event_id = ?", [json.dumps({"supporting_evidence": ["EV-test", "D-missing"], "agent_report": {"summary": "Recorded report"}}), run_id, events[0][0]])
            con.execute("UPDATE raw_events SET payload = ? WHERE run_id = ? AND event_id = ?", [json.dumps({"evidence": [{"evidence_id": "EV-test", "content": "Recorded evidence"}]}), run_id, events[1][0]])
        finally:
            con.close()
        try:
            _, steps = self.api_db.fetch_steps(run_id)
            details = next(step["source_details"] for step in steps if step["event_id"] == events[0][0])
            self.assertEqual(details["agent_report"]["summary"], "Recorded report")
            self.assertEqual(details["resolved_evidence"][0]["content"], "Recorded evidence")
            self.assertEqual(details["missing_evidence_ids"], ["D-missing"])
        finally:
            con = duckdb.connect(str(self.db_path))
            for event_id, payload in events:
                con.execute("UPDATE raw_events SET payload = ? WHERE run_id = ? AND event_id = ?", [payload, run_id, event_id])
            con.close()

    def test_assessments_are_not_counted_as_failure_labels(self) -> None:
        con = duckdb.connect(str(self.db_path))
        try:
            success_run = con.execute("SELECT run_id FROM runs WHERE outcome = 'success' LIMIT 1").fetchone()[0]
            con.execute("INSERT INTO annotations (run_id, label_type, label) VALUES ('assessment-test', 'assessment', 'reference_differs')")
            con.execute("INSERT INTO annotations (run_id, label_type, label) VALUES ('assessment-test', 'observation', 'retrieval_gap')")
            con.execute("INSERT INTO annotations (run_id, label_type, label) VALUES (?, 'heuristic', 'successful_retry')", [success_run])
        finally:
            con.close()
        try:
            self.api_db.clear_cached_queries()
            labels = self.api_db.fetch_analytics_failure_labels()
            overview = self.api_db.fetch_analytics_overview()
            self.assertFalse(any(row["label_type"] in {"assessment", "observation"} for row in labels))
            self.assertFalse(any(row["label"] == "successful_retry" for row in labels))
            self.assertFalse(any(row["label"] in {"reference_differs", "retrieval_gap"} for row in overview["top_failure_labels"]))
            self.assertFalse(any(row["label"] == "successful_retry" for row in overview["top_failure_labels"]))
        finally:
            con = duckdb.connect(str(self.db_path))
            con.execute("DELETE FROM annotations WHERE run_id = 'assessment-test'")
            con.execute("DELETE FROM annotations WHERE label = 'successful_retry'")
            con.close()
            self.api_db.clear_cached_queries()

    def test_assessment_filter_and_analytics_cohort(self) -> None:
        import json

        con = duckdb.connect(str(self.db_path))
        try:
            run_id, original_metadata = con.execute("SELECT run_id, metadata FROM runs LIMIT 1").fetchone()
            metadata = json.loads(original_metadata or "{}")
            metadata["answer_assessment"] = "reference_differs"
            con.execute("UPDATE runs SET metadata = ? WHERE run_id = ?", [json.dumps(metadata), run_id])
            con.execute("INSERT INTO annotations (run_id, label_type, label) VALUES (?, 'assessment', 'reference_differs')", [run_id])
            con.execute("INSERT INTO annotations (run_id, label_type, label) VALUES (?, 'observation', 'retrieval_gap')", [run_id])
        finally:
            con.close()
        try:
            self.api_db.clear_cached_queries()
            total, items = self.api_db.fetch_runs(
                outcome="all", q=None, tool=None, source="all", min_steps=None, max_steps=None,
                has_errors="all", min_error_steps=None, max_error_steps=None, step_type="all",
                label=None, started_after=None, started_before=None, sort_by="run_id", sort_dir="asc",
                limit=1000, offset=0, answer_assessment="reference_differs",
            )
            overview = self.api_db.fetch_analytics_overview()
            self.assertEqual(total, 1)
            self.assertEqual(items[0]["run_id"], run_id)
            self.assertEqual(overview["assessment_counts"]["reference_differs"], 1)
            self.assertIn({"label": "retrieval_gap", "run_count": 1}, overview["reasoning_observations"])
        finally:
            con = duckdb.connect(str(self.db_path))
            con.execute("UPDATE runs SET metadata = ? WHERE run_id = ?", [original_metadata, run_id])
            con.execute("DELETE FROM annotations WHERE run_id = ? AND label_type IN ('assessment', 'observation')", [run_id])
            con.close()
            self.api_db.clear_cached_queries()

    def test_unknown_reference_assessment_remains_not_evaluated(self) -> None:
        import json
        from enrich_decision_explorer import enrich, run_id_for
        input_path = self.tmp_dir / "assessment-input.jsonl"
        benchmark_path = self.tmp_dir / "assessment-benchmark.json"
        scenarios_path = self.tmp_dir / "assessment-scenarios.csv"
        output_path = self.tmp_dir / "assessment-output.jsonl"
        input_path.write_text(json.dumps({"run_id": run_id_for("Test query"), "event_type": "final_outcome", "payload": {"outcome": "success"}}) + "\n")
        benchmark_path.write_text(json.dumps({"cases": [{"case_id": "T1"}]}))
        scenarios_path.write_text("case_id,question\nT1,Test query\n")
        enrich(input_path, benchmark_path, scenarios_path, output_path)
        payload = json.loads(output_path.read_text())["payload"]
        self.assertEqual(payload["answer_assessment"], "not_evaluated")
        self.assertEqual(payload["outcome"], "success")

    def test_live_decision_explorer_endpoint_replaces_retried_run(self) -> None:
        from app import main as api_main

        live_file = self.tmp_dir / "decision_explorer_live.jsonl"
        base = {
            "run_id": "live-run",
            "dataset_name": "decision_explorer_industrial_diagnostics_v1",
            "event_type": "action",
            "payload": {},
        }
        with patch.object(api_main, "DECISION_EXPLORER_LIVE_FILE", live_file), \
             patch.object(api_main, "run_ingest", return_value={"ok": True}):
            first = api_main.ingest_decision_explorer([{**base, "event_id": "old"}])
            second = api_main.ingest_decision_explorer([{**base, "event_id": "new"}])

        self.assertTrue(first["ok"] and second["ok"])
        contents = live_file.read_text()
        self.assertNotIn('"event_id": "old"', contents)
        self.assertIn('"event_id": "new"', contents)

    @classmethod
    def setUpClass(cls) -> None:
        cls.repo_root = Path(__file__).resolve().parents[1]
        cls.tmp_dir_obj = tempfile.TemporaryDirectory()
        cls.tmp_dir = Path(cls.tmp_dir_obj.name)
        cls.generated_dir = cls.tmp_dir / "generated"
        cls.manifest_path = cls.tmp_dir / "manifest.jsonl"
        cls.db_path = cls.tmp_dir / "traces.duckdb"
        cls.normalized_path = cls.tmp_dir / "normalized.jsonl"

        generator_cmd = [
            sys.executable,
            str(cls.repo_root / "data" / "generate_traces.py"),
            "--out-dir",
            str(cls.generated_dir),
            "--manifest-file",
            str(cls.manifest_path),
            "--profile",
            "small",
            "--seed",
            "7",
            "--overwrite",
        ]
        ingest_cmd = [
            sys.executable,
            str(cls.repo_root / "scripts" / "ingest_assetops.py"),
            "--raw-dir",
            str(cls.generated_dir),
            "--manifest-file",
            str(cls.manifest_path),
            "--db-path",
            str(cls.db_path),
            "--normalized-out",
            str(cls.normalized_path),
        ]

        generator_run = subprocess.run(generator_cmd, capture_output=True, text=True)
        if generator_run.returncode != 0:
            raise RuntimeError(f"Generator failed:\n{generator_run.stdout}\n{generator_run.stderr}")

        ingest_run = subprocess.run(ingest_cmd, capture_output=True, text=True)
        if ingest_run.returncode != 0:
            raise RuntimeError(f"Ingestion failed:\n{ingest_run.stdout}\n{ingest_run.stderr}")

        os.environ["TRACE_DB_PATH"] = str(cls.db_path)
        sys.path.insert(0, str(cls.repo_root / "apps" / "api"))
        from app import db as api_db  # noqa: WPS433

        cls.api_db = api_db

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp_dir_obj.cleanup()

    def test_core_tables_and_counts_exist(self) -> None:
        con = duckdb.connect(str(self.db_path), read_only=True)
        try:
            raw_events = con.execute("SELECT count(*) FROM raw_events").fetchone()[0]
            derived_runs = con.execute("SELECT count(*) FROM derived_runs").fetchone()[0]
            derived_steps = con.execute("SELECT count(*) FROM derived_steps").fetchone()[0]
            runs = con.execute("SELECT count(*) FROM runs").fetchone()[0]
            steps = con.execute("SELECT count(*) FROM steps").fetchone()[0]
        finally:
            con.close()

        self.assertGreater(raw_events, 0)
        self.assertGreater(derived_runs, 0)
        self.assertGreater(derived_steps, 0)
        self.assertEqual(derived_runs, runs)
        self.assertEqual(derived_steps, steps)

    def test_heuristic_labels_present(self) -> None:
        con = duckdb.connect(str(self.db_path), read_only=True)
        try:
            heuristic_count = con.execute(
                "SELECT count(*) FROM annotations WHERE label_type = 'heuristic'"
            ).fetchone()[0]
            taxonomy_count = con.execute(
                "SELECT count(*) FROM annotations WHERE label_type = 'taxonomy'"
            ).fetchone()[0]
        finally:
            con.close()

        self.assertGreater(heuristic_count, 0)
        self.assertGreater(taxonomy_count, 0)

    def test_compare_and_report_work(self) -> None:
        total, items = self.api_db.fetch_runs(
            outcome="all",
            q=None,
            tool=None,
            source="all",
            min_steps=None,
            max_steps=None,
            has_errors="all",
            min_error_steps=None,
            max_error_steps=None,
            step_type="all",
            label=None,
            started_after=None,
            started_before=None,
            sort_by="run_id",
            sort_dir="asc",
            limit=500,
            offset=0,
        )
        self.assertGreater(total, 0)

        fail_run = next((row["run_id"] for row in items if row["outcome"] == "fail"), None)
        success_run = next((row["run_id"] for row in items if row["outcome"] == "success"), None)
        self.assertIsNotNone(fail_run)
        self.assertIsNotNone(success_run)

        comparison = self.api_db.fetch_compare(fail_run, success_run, mode="aligned")
        self.assertIsNotNone(comparison)
        self.assertGreater(comparison["total_pairs"], 0)

        report = self.api_db.fetch_run_report(fail_run)
        self.assertIsNotNone(report)
        self.assertIn("failure_summary", report)
        self.assertIn("top_tools", report)

    def test_week12_week15_case_study_and_evaluation_features(self) -> None:
        total, items = self.api_db.fetch_runs(
            outcome="all",
            q=None,
            tool=None,
            source="all",
            min_steps=None,
            max_steps=None,
            has_errors="all",
            min_error_steps=None,
            max_error_steps=None,
            step_type="all",
            label=None,
            started_after=None,
            started_before=None,
            sort_by="run_id",
            sort_dir="asc",
            limit=20,
            offset=0,
        )
        self.assertGreater(total, 0)
        run_id = items[0]["run_id"]

        case_study = self.api_db.upsert_case_study(
            run_id,
            {"title": "Test Case", "focus": "verification", "status": "active"},
        )
        self.assertEqual(case_study["run_id"], run_id)
        studies = self.api_db.fetch_case_studies(status="all", limit=100, offset=0)
        self.assertTrue(any(item["run_id"] == run_id for item in studies))

        note = self.api_db.insert_review_note(
            run_id,
            {"reviewer": "qa", "label": "debug", "note": "Looks consistent with expected failure path."},
        )
        self.assertEqual(note["run_id"], run_id)
        notes = self.api_db.fetch_review_notes(run_id, limit=20, offset=0)
        self.assertGreaterEqual(len(notes), 1)

        assignment = self.api_db.assign_benchmark_subset(
            run_id,
            {"subset_name": "unit_test_subset", "rationale": "unit test assignment"},
        )
        self.assertEqual(assignment["run_id"], run_id)
        subsets = self.api_db.fetch_benchmark_subsets(subset_name="unit_test_subset", limit=20, offset=0)
        self.assertTrue(any(item["run_id"] == run_id for item in subsets))

        auto_counts = self.api_db.auto_build_benchmark_subsets()
        self.assertIsInstance(auto_counts, dict)

    def test_agent_reasoning_signals_and_cohort_filter(self) -> None:
        con = duckdb.connect(str(self.db_path))
        try:
            run_id = con.execute("SELECT run_id FROM runs LIMIT 1").fetchone()[0]
            con.execute(
                """INSERT INTO steps
                (run_id, step_idx, step_type, text, error_flag, agent_id, status, inferred_intent)
                VALUES (?, 996, 'action', 'Diagnosis A', false,
                        'diagnostic_expert', 'success', 'diagnostic_expert.analyze (pass 1)'),
                       (?, 997, 'action', 'Diagnosis A', false,
                        'pattern_agent', 'success', 'pattern_agent.analyze (pass 1)'),
                       (?, 998, 'action', 'Diagnosis B', false,
                        'aggressive_agent', 'success', 'aggressive_agent.analyze (pass 1)'),
                       (?, 999, 'action', 'first-pass agents disagree', false,
                        'verification', 'success', 'assess_evidence_sufficiency'),
                       (?, 1000, 'action', 'repeat check', false,
                        'verification', 'success', 'verification.analyze (pass 2)'),
                       (?, 1001, 'action', 'review gate', false,
                        'human_review_coordinator', 'success', 'REQUIRES_HUMAN_REVIEW')""",
                [run_id, run_id, run_id, run_id, run_id, run_id],
            )
        finally:
            con.close()
        self.api_db.clear_cached_queries()
        overview = self.api_db.fetch_analytics_overview()
        signals = {item["label"]: item["run_count"] for item in overview["agent_reasoning_signals"]}
        self.assertEqual(signals["agent_disagreement"], 1)
        self.assertEqual(signals["evidence_warning"], 1)
        self.assertEqual(signals["repeated_verification"], 1)
        self.assertEqual(signals["human_review_requested"], 1)

        total, items = self.api_db.fetch_runs(
            outcome="all", q=None, tool=None, source="all", answer_assessment="all",
            agent_signal="agent_disagreement", min_steps=None, max_steps=None,
            has_errors="all", min_error_steps=None, max_error_steps=None,
            step_type="all", label=None, started_after=None, started_before=None,
            sort_by="run_id", sort_dir="asc", limit=100, offset=0,
        )
        self.assertEqual(total, 1)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["run_id"], run_id)
        con = duckdb.connect(str(self.db_path))
        try:
            con.execute("DELETE FROM steps WHERE run_id = ? AND step_idx >= 996", [run_id])
        finally:
            con.close()
        self.api_db.clear_cached_queries()


if __name__ == "__main__":
    unittest.main()
