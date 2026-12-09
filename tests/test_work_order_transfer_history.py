"""Verify Job Card transfer history only returns authorized matching lines."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

class Doc:
    def __init__(self, **values): self.__dict__.update(values)
    def get(self, key, default=None): return getattr(self, key, default)
    def check_permission(self, permission): pass

frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **kwargs: lambda fn: fn
frappe.PermissionError = PermissionError
frappe.throw = lambda msg, *args: (_ for _ in ()).throw((args[0] if args else ValueError)(msg))
frappe.has_permission = Mock(return_value=True)
frappe.get_meta = Mock(return_value=Mock(has_field=Mock(return_value=True)))
frappe.get_list = Mock()
frappe.get_all = Mock()
frappe.get_doc = Mock()
spec = importlib.util.spec_from_file_location("transfer_history_tested", Path(__file__).resolve().parents[1] / "erpnext_ui/transfer_history.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe}): spec.loader.exec_module(module)

class TransferHistoryTests(unittest.TestCase):
    def setUp(self):
        frappe.has_permission.side_effect = None
        frappe.has_permission.return_value = True
        self.order = Doc(name="WO1", company="C1", wip_warehouse="WIP")
        self.card = Doc(name="JC1", company="C1", work_order="WO1")
        self.request = Doc(name="MR1", company="C1", custom_store_job_card="JC1", items=[Doc(name="MRI1", item_code="ITEM")])
        def item(name, request, request_item, destination, code="ITEM"):
            return Doc(name=name, item_code=code, item_name=code, qty=2, uom="Nos", transfer_qty=2, stock_uom="Nos", s_warehouse="STORE", t_warehouse=destination, material_request=request, material_request_item=request_item)
        self.entry = Doc(name="SE1", docstatus=1, posting_date="2026-12-08", is_return=0, items=[item("GOOD", "MR1", "MRI1", "WIP"), item("OTHER", "MR1", "OTHER", "WIP"), item("WRONG-WAREHOUSE", "MR1", "MRI1", "OTHER")])
        docs = {("Work Order", "WO1"): self.order, ("Material Request", "MR1"): self.request, ("Job Card", "JC1"): self.card, ("Stock Entry", "SE1"): self.entry}
        frappe.get_doc.side_effect = lambda dt, name: docs[(dt, name)]
        frappe.get_list.side_effect = lambda dt, **kwargs: [Doc(name="MR1")] if dt == "Material Request" else [Doc(name="SE1")]
        frappe.get_all.return_value = ["SE1"]

    def test_only_verified_request_item_and_wip_are_included(self):
        result = module.job_card_transfers("WO1")
        self.assertTrue(result["available"])
        self.assertEqual([item["name"] for item in result["entries"][0]["items"]], ["GOOD"])
        self.assertEqual(result["entries"][0]["items"][0]["job_card"], "JC1")

    def test_return_is_matched_from_wip_not_to_wip(self):
        self.entry.is_return = 1
        self.entry.items[0].s_warehouse = "WIP"
        self.entry.items[0].t_warehouse = "STORE"
        result = module.job_card_transfers("WO1")
        self.assertEqual([item["name"] for item in result["entries"][0]["items"]], ["GOOD"])
        self.assertEqual(result["entries"][0]["is_return"], 1)

    def test_wrong_work_order_or_unreadable_stock_entry_is_excluded(self):
        self.card.work_order = "OTHER"
        self.assertEqual(module.job_card_transfers("WO1")["entries"], [])
        self.card.work_order = "WO1"
        frappe.has_permission.side_effect = lambda dt, permission, doc=None: dt != "Stock Entry" or doc is None
        self.assertEqual(module.job_card_transfers("WO1")["entries"], [])

    def test_missing_request_access_is_explicit(self):
        frappe.has_permission.side_effect = lambda dt, permission, doc=None: dt != "Material Request"
        self.assertEqual(module.job_card_transfers("WO1"), {"available": False, "entries": []})
