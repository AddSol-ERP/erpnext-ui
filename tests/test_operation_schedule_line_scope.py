"""Schedule lookup never applies one sales line's dates to another."""
import importlib.util
import sys
import types
import unittest
from datetime import date, datetime
from pathlib import Path
from unittest.mock import patch

frappe = types.ModuleType("frappe")
frappe._ = lambda value: value
utils = types.ModuleType("frappe.utils")
utils.cint = int
utils.flt = float
utils.getdate = lambda value: value
predesign = types.ModuleType("erpnext_ui.planning_api.predesign_queries")
predesign.resolve_company = lambda filters: "Company"
master = types.ModuleType("erpnext_ui.planning_master_data")
master.OPERATION_BUDGET_RATE_FIELD = "custom_budget_rate"
master.OPERATION_HEAD_FIELD = "custom_operation_head"
spec = importlib.util.spec_from_file_location("operation_queries_test", Path(__file__).resolve().parents[1] / "erpnext_ui/planning_api/operation_queries.py")
queries = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, "frappe.utils": utils, "erpnext_ui.planning_api.predesign_queries": predesign, "erpnext_ui.planning_master_data": master}):
    spec.loader.exec_module(queries)


class Row(dict):
    __getattr__ = dict.get


class ScheduleLineScopeTests(unittest.TestCase):
    def test_report_compares_work_order_dates_with_operation_plan(self):
        operation = Row(work_order="WO", operation="Weld", time_in_mins=60, budget_rate=10, custom_rate=10,
            planned_start=None, planned_end=None, preferred_start=datetime(2026, 1, 3, 9), preferred_end=datetime(2026, 1, 6, 17))
        plan = {"start_date": date(2026, 1, 1), "end_date": date(2026, 1, 4)}
        with patch.object(queries, "_efforts_for", return_value=[]), patch.object(queries, "getdate", side_effect=lambda value: value.date() if isinstance(value, datetime) else value), patch.object(queries, "flt", side_effect=lambda value, precision=None: round(float(value or 0), precision) if precision is not None else float(value or 0)):
            row = queries._head_detail_row("Project", "Weld", [operation], plan, {}, {}, "INR")
        self.assertEqual(row["work_order_start_variance"], 2)
        self.assertEqual(row["work_order_end_variance"], 2)

    def test_two_lines_remain_separate_and_ambiguous_line_is_skipped(self):
        headers = [Row(name="P1", project="Project", sales_order_item="L1"), Row(name="P2", project="Project", sales_order_item="L2"), Row(name="P3", project="Project", sales_order_item="L3"), Row(name="P4", project="Project", sales_order_item="L3")]
        rows = [Row(parent="P1", operation_head="Weld", start_date="2026-01-01", end_date="2026-01-02"), Row(parent="P2", operation_head="Weld", start_date="2026-02-01", end_date="2026-02-02")]
        def get_all(doctype, **kwargs):
            if doctype == "Operation Schedule Plan":
                return headers
            self.assertEqual(set(kwargs["filters"]["parent"][1]), {"P1", "P2"})
            return rows
        with patch.object(frappe, "db", types.SimpleNamespace(exists=lambda *args: True), create=True), patch.object(frappe, "get_all", side_effect=get_all, create=True):
            plans = queries._operation_schedule_plan(["Project"])
        self.assertEqual(plans[("Project", "L1", "Weld")]["start_date"], "2026-01-01")
        self.assertEqual(plans[("Project", "L2", "Weld")]["start_date"], "2026-02-01")
        self.assertNotIn(("Project", "L3", "Weld"), plans)


if __name__ == "__main__":
    unittest.main()
