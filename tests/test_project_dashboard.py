"""Project dashboard only exposes permitted parents and matching item rows."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Row(dict):
    __getattr__ = dict.get
    __setattr__ = dict.__setitem__
    def check_permission(self, permission):
        if self.get("denied"):
            raise PermissionError()

frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **kwargs: lambda fn: fn
frappe.PermissionError = PermissionError
frappe.throw = lambda message, *args: (_ for _ in ()).throw((args[0] if args else ValueError)(message))
frappe.has_permission = Mock()
frappe.get_meta = Mock()
frappe.get_list = Mock()
frappe.get_all = Mock()
frappe.get_doc = Mock()
frappe.db = Mock()
utils = types.ModuleType("frappe.utils")
utils.strip_html_tags = lambda value: value.replace("<p>", "").replace("</p>", "")
spec = importlib.util.spec_from_file_location("project_dashboard_tested", Path(__file__).resolve().parents[1] / "erpnext_ui/project_dashboard.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, "frappe.utils": utils}):
    spec.loader.exec_module(module)

class ProjectDashboardTests(unittest.TestCase):
    def setUp(self):
        frappe.has_permission.side_effect = lambda dt, action, doc=None: doc != "DENIED"
        frappe.get_meta.return_value.has_field.side_effect = lambda name: name in ("company", "project")
        frappe.get_all.return_value = ["MR1", "DENIED"]
        def get_list(dt, **kwargs):
            return [] if kwargs.get("pluck") else [Row(name="MR1"), Row(name="DENIED")]
        frappe.get_list.side_effect = get_list
        self.document = Row(name="MR1", docstatus=1, status="Pending", material_request_type="Purchase", items=[Row(project="P1", item_code="A", qty=2, uom="Nos"), Row(project="P2", item_code="SECRET", qty=9, uom="Nos")])
        frappe.get_doc.side_effect = lambda dt, name: self.document

    def test_mixed_project_rows_and_unreadable_parent_are_excluded(self):
        rows = module._rows("P1", "C1", "requests")
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["type"], "Purchase")
        self.assertEqual([item["item_code"] for item in rows[0]["items"]], ["A"])
        self.assertEqual(rows[0]["items"][0]["qty"], 2)

    def test_job_context_requires_access_and_matching_project(self):
        self.document.custom_store_work_order = "WO1"
        self.document.custom_store_job_card = "JC1"
        frappe.db.get_value.side_effect = lambda dt, name, field: "P1" if name == "WO1" else "P2"
        rows = module._rows("P1", "C1", "requests")
        self.assertEqual(rows[0]["context"], {"work_order": "WO1"})
        frappe.has_permission.side_effect = lambda dt, action, doc=None: doc not in ("DENIED", "WO1")
        self.assertEqual(module._rows("P1", "C1", "requests")[0]["context"], {})

    def test_production_plan_includes_all_project_finished_items(self):
        self.document.po_items = [Row(item_code="FG1", description="<p>Panel</p>", planned_qty=3, stock_uom="Nos"), Row(item_code="FG2", project="P1", planned_qty=2), Row(item_code="OTHER", project="P2", planned_qty=1)]
        rows = module._rows("P1", "C1", "plans")
        self.assertEqual([item["item_code"] for item in rows[0]["items"]], ["FG1", "FG2"])
        self.assertEqual(rows[0]["items"][0]["description"], "Panel")
        self.assertEqual(rows[0]["items"][0]["qty"], 3)

    def test_work_order_and_bom_finished_item_details(self):
        self.document.update(production_item="FG1", item="FG2", item_name="Panel", description="<p>Steel panel</p>", qty=3, quantity=1, stock_uom="Nos", uom="Nos")
        self.assertEqual(module._rows("P1", "C1", "orders")[0]["items"][0]["item_name"], "Panel")
        bom_items = module._rows("P1", "C1", "boms")[0]["items"]
        self.assertEqual(len(bom_items), 1)
        item = bom_items[0]
        self.assertEqual((item["item_code"], item["qty"], item["description"]), ("FG2", 1, "Steel panel"))
        self.assertEqual(module._rows("P1", "C1", "boms")[0]["item"], "FG2")

    def test_document_list_exposes_create_permission_and_project_company(self):
        project = Row(name="P1", company="C1")
        with patch.object(module, "_project", return_value=project), patch.object(module, "_rows", return_value=[]):
            frappe.has_permission.side_effect = lambda doctype, action, **kwargs: action == "create"
            result = module.documents("P1", "requests")
            self.assertEqual((result["project"], result["kind"], result["company"], result["can_create"]), ("P1", "requests", "C1", True))
            frappe.has_permission.side_effect = lambda *args, **kwargs: False
            self.assertFalse(module.documents("P1", "requests")["can_create"])

    def test_status_options_preserve_alternative_statuses_while_filtering(self):
        project = Row(name="P1", company="C1")
        rows = [
            {"name": "MR1", "status": "Pending", "docstatus": 1, "type": "Purchase", "supplier": "", "item": "", "items": []},
            {"name": "MR2", "status": "Ordered", "docstatus": 1, "type": "Purchase", "supplier": "", "item": "", "items": []},
            {"name": "MR3", "status": "Pending", "docstatus": 1, "type": "Material Transfer", "supplier": "", "item": "", "items": []},
        ]
        with patch.object(module, "_project", return_value=project), patch.object(module, "_rows", return_value=rows):
            result = module.documents("P1", "requests", status="Pending", request_type="Purchase")
        self.assertEqual(result["statuses"], {"Pending": 1, "Ordered": 1})
        self.assertEqual([row["name"] for row in result["rows"]], ["MR1"])

    def test_no_doctype_permission_returns_none(self):
        frappe.has_permission.side_effect = lambda *args, **kwargs: False
        frappe.get_doc.reset_mock()
        self.assertIsNone(module._rows("P1", "C1", "requests"))
        frappe.get_doc.assert_not_called()

    def test_parent_project_only_inherits_for_blank_rows(self):
        self.document.project = "P1"
        self.document.items = [Row(project=None, item_code="INHERITED"), Row(project="P2", item_code="OTHER")]
        rows = module._rows("P1", "C1", "requests")
        self.assertEqual([item["item_code"] for item in rows[0]["items"]], ["INHERITED"])

    def test_dashboard_hides_bom_tile_only_for_direct_planning(self):
        project = Row(name="P1", company="C1", project_name="Project", status="Open", is_active="Yes", percent_complete=0, expected_end_date=None)
        with patch.object(module, "_project", return_value=project), patch.object(module, "_rows", return_value=[]) as rows:
            frappe.has_permission.side_effect = lambda *args, **kwargs: True
            frappe.db.get_value.side_effect = None
            frappe.db.get_value.return_value = "Direct planning"
            result = module.dashboard("P1")
            self.assertNotIn("boms", result["statistics"])
            self.assertTrue(all(call.args[2] != "boms" for call in rows.call_args_list))
            rows.reset_mock()
            for mode in (None, "BOM-based"):
                frappe.db.get_value.return_value = mode
                self.assertIn("boms", module.dashboard("P1")["statistics"])

    def test_planning_counts_match_project_lists_and_omit_unreadable_documents(self):
        predesign = "PreDesign Cost"
        schedule = "Operation Schedule Plan"
        parents = {
            (predesign, "P1"): ["PDC-1", "DENIED"],
            (schedule, "P1"): ["OSP-1", "OSP-2"],
            (schedule, "P2"): ["OSP-3"],
        }

        def get_list(doctype, *, filters, **kwargs):
            if doctype not in (predesign, schedule):
                return []
            self.assertEqual(filters, {"project": filters["project"]})
            return [Row(name=name) for name in parents.get((doctype, filters["project"]), [])]

        def get_doc(doctype, name):
            return Row(name=name, company="C1", project_name=name, docstatus=2 if name == "OSP-2" else 0)

        with (
            patch.object(frappe.get_list, "side_effect", get_list),
            patch.object(frappe.get_doc, "side_effect", get_doc),
            patch.object(frappe.db.get_value, "side_effect", lambda *args: None),
        ):
            first = module.dashboard("P1")["statistics"]
            second = module.dashboard("P2")["statistics"]
            self.assertEqual(first["predesignCost"]["total"], 1)
            self.assertEqual(first["operationSchedulePlan"]["total"], 2)
            self.assertEqual(second["predesignCost"]["total"], 0)
            self.assertEqual(second["operationSchedulePlan"]["total"], 1)
            frappe.has_permission.side_effect = lambda doctype, *args, **kwargs: doctype != predesign
            self.assertNotIn("predesignCost", module.dashboard("P1")["statistics"])
