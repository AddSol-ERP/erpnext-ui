"""Direct-planning BOM drafts are scoped to the project company."""

import importlib.util
import hashlib
import json
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Doc(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__

	def check_permission(self, action):
		if self.get("deny"):
			raise PermissionError(action)

	def append(self, field, value):
		self.setdefault(field, []).append(value)

	def set(self, field, value):
		self[field] = value


class DirectPlanningTest(unittest.TestCase):
	def setUp(self):
		frappe = types.ModuleType("frappe")
		frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
		frappe.whitelist = lambda **_: lambda fn: fn
		frappe.db = types.SimpleNamespace(get_value=Mock(return_value="SETTINGS"))
		frappe.has_permission = Mock()
		frappe.get_cached_value = Mock(return_value="INR")
		self.bom = Doc(flags=Doc())
		frappe.new_doc = Mock(return_value=self.bom)
		self.settings = Doc(company="C1", planning_mode="Direct planning", placeholder_item="SERVICE", placeholder_uom="Nos", routing=None)
		self.item = Doc(name="FG", stock_uom="Nos", is_stock_item=1)
		self.placeholder = Doc(name="SERVICE", stock_uom="Nos", is_stock_item=0)
		documents = {("Project", "P1"): Doc(name="P1", company="C1"),
			("UI Manufacturing Planning Settings", "SETTINGS"): self.settings,
			("Item", "FG"): self.item, ("Item", "SERVICE"): self.placeholder}
		frappe.get_doc = Mock(side_effect=lambda dt, name: documents[(dt, name)])
		self.documents = documents
		self.frappe = frappe
		spec = importlib.util.spec_from_file_location("direct_planning_tested", Path(__file__).resolve().parents[1] / "erpnext_ui/direct_planning.py")
		self.module = importlib.util.module_from_spec(spec)
		with patch.dict(sys.modules, {"frappe": frappe}):
			spec.loader.exec_module(self.module)

	def test_draft_has_company_currency_and_non_stock_zero_rate(self):
		bom = self.module.prepare_bom("P1", "FG")
		self.assertEqual((bom.company, bom.project, bom.item, bom.currency), ("C1", "P1", "FG", "INR"))
		self.assertEqual((bom.quantity, bom.is_default), (1, 0))
		self.assertEqual((bom["items"][0]["item_code"], bom["items"][0]["rate"]), ("SERVICE", 0))
		self.assertEqual(bom["items"][0]["include_item_in_manufacturing"], 0)

	def test_stock_placeholder_is_rejected(self):
		self.placeholder.is_stock_item = 1
		with self.assertRaisesRegex(ValueError, "non-stock"):
			self.module.prepare_bom("P1", "FG")

	def test_wrong_company_configuration_is_rejected(self):
		self.settings.company = "C2"
		with self.assertRaisesRegex(ValueError, "not configured"):
			self.module.prepare_bom("P1", "FG")

	def test_placeholder_guard_rejects_native_rate_and_inclusion_changes(self):
		bom = self.module.prepare_bom("P1", "FG")
		self.module.validate_placeholder(bom, "SERVICE")
		bom["items"][0]["rate"] = 12
		with self.assertRaisesRegex(ValueError, "zero cost"):
			self.module.validate_placeholder(bom, "SERVICE")
		bom["items"][0]["rate"] = 0
		bom["items"][0]["include_item_in_manufacturing"] = 1
		with self.assertRaisesRegex(ValueError, "cannot be transferred"):
			self.module.validate_placeholder(bom, "SERVICE")

	def test_placeholder_guard_rejects_additional_material(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom["items"].append({"item_code": "RAW"})
		with self.assertRaisesRegex(ValueError, "only the configured"):
			self.module.validate_placeholder(bom, "SERVICE")

	def test_generated_placeholder_restores_non_stock_settings_after_item_fetch(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom.flags.direct_planning_placeholder = "SERVICE"
		bom["items"][0].update({"include_item_in_manufacturing": 1, "do_not_explode": 0, "bom_no": "CHILD"})
		self.module.normalize_generated_placeholder(bom)
		self.module.validate_placeholder(bom, "SERVICE")
		self.assertEqual(bom["items"][0]["do_not_explode"], 1)
		self.assertIsNone(bom["items"][0]["bom_no"])

	def test_regular_bom_is_not_changed_by_placeholder_hook(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom["items"][0]["include_item_in_manufacturing"] = 1
		self.module.normalize_generated_placeholder(bom)
		self.assertEqual(bom["items"][0]["include_item_in_manufacturing"], 1)

	def test_placeholder_guard_accepts_string_zero_from_frappe(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom["items"][0]["include_item_in_manufacturing"] = "0"
		self.module.validate_placeholder(bom, "SERVICE")

	def test_plan_draft_preserves_user_quantity_and_checks_warehouses(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom.update({"name": "B1", "docstatus": 1})
		self.documents[("BOM", "B1")] = bom
		self.frappe.new_doc.return_value = Doc()
		manufacturing = types.ModuleType("erpnext_ui.manufacturing")
		manufacturing.warehouse = Mock()
		with patch.dict(sys.modules, {"erpnext_ui.manufacturing": manufacturing}):
			plan = self.module.prepare_plan("P1", "B1", "3.5", "RAW", "FINISHED", "2026-12-12")
		self.assertEqual(plan["po_items"][0]["planned_qty"], 3.5)
		self.assertEqual(plan["po_items"][0]["bom_no"], "B1")
		self.assertEqual(plan["po_items"][0]["warehouse"], "FINISHED")
		self.assertEqual(manufacturing.warehouse.call_count, 2)

	def test_plan_draft_rejects_other_project_bom(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom.update({"name": "B1", "docstatus": 1, "project": "OTHER"})
		self.documents[("BOM", "B1")] = bom
		manufacturing = types.ModuleType("erpnext_ui.manufacturing")
		manufacturing.warehouse = Mock()
		with patch.dict(sys.modules, {"erpnext_ui.manufacturing": manufacturing}):
			with self.assertRaisesRegex(ValueError, "project and company"):
				self.module.prepare_plan("P1", "B1", 1, "RAW", "FINISHED", "2026-12-12")

	def test_create_documents_checks_placeholder_after_insert_and_submit(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom.name = "B1"
		bom.insert = Mock()
		bom.submit = Mock()
		plan = Doc(insert=Mock())
		with patch.object(self.module, "prepare_bom", return_value=bom), patch.object(self.module, "prepare_plan", return_value=plan) as prepare, patch.object(self.module, "validate_placeholder") as validate:
			result = self.module.create_documents("P1", "FG", 5, "RAW", "FINISHED", "2026-12-12")
		self.assertIs(result, plan)
		bom.insert.assert_called_once()
		bom.submit.assert_called_once()
		self.assertEqual(validate.call_count, 2)
		prepare.assert_called_once_with("P1", "B1", 5, "RAW", "FINISHED", "2026-12-12")
		plan.insert.assert_called_once()

	def test_create_documents_handles_item_fetch_on_insert_and_submit(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom.name = "B1"
		def validate_after_fetch():
			bom["items"][0]["include_item_in_manufacturing"] = 1
			self.module.normalize_generated_placeholder(bom)
		bom.insert = Mock(side_effect=validate_after_fetch)
		bom.submit = Mock(side_effect=validate_after_fetch)
		plan = Doc(insert=Mock())
		with patch.object(self.module, "prepare_bom", return_value=bom), patch.object(self.module, "prepare_plan", return_value=plan):
			self.module.create_documents("P1", "FG", 5, "RAW", "FG-WH", "2026-12-12")
		self.assertEqual(bom["items"][0]["include_item_in_manufacturing"], 0)
		self.assertIsNone(bom.flags.get("direct_planning_placeholder"))
		plan.insert.assert_called_once()

	def test_create_documents_fails_if_validation_changes_placeholder_rate(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom.name = "B1"
		bom.insert = Mock(side_effect=lambda: bom["items"][0].update({"rate": 42}))
		bom.submit = Mock()
		with patch.object(self.module, "prepare_bom", return_value=bom):
			with self.assertRaisesRegex(ValueError, "zero cost"):
				self.module.create_documents("P1", "FG", 5, "RAW", "FINISHED", "2026-12-12")
		bom.submit.assert_not_called()

	def test_create_documents_persists_selected_material_options(self):
		bom = self.module.prepare_bom("P1", "FG")
		bom.name = "B1"
		bom.insert = Mock()
		bom.submit = Mock()
		plan = Doc(insert=Mock())
		options = {"include_safety_stock": 1, "mr_items": [{"item_code": "RAW", "quantity": 2}]}
		with patch.object(self.module, "prepare_bom", return_value=bom), patch.object(self.module, "prepare_plan", return_value=plan):
			self.module.create_documents("P1", "FG", 5, "RAW", "FG-WH", "2026-12-12", options=options)
		self.assertEqual(plan["include_safety_stock"], 1)
		self.assertEqual(plan["mr_items"], [{"item_code": "RAW", "quantity": 2}])
		plan.insert.assert_called_once()

	def test_create_endpoint_retries_return_existing_plan(self):
		key = "84b84cc4-f37b-494e-95e1-35d2e101ad23"
		payload = ["P1", "SO1", "ROW1", 5.0, "RAW", "FG-WH", "2026-12-12"]
		digest = hashlib.sha256(json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
		self.frappe.db.exists = Mock(return_value=True)
		self.frappe.session = types.SimpleNamespace(user="operator")
		self.documents[("UI Direct Planning Request", key)] = Doc(requested_by="operator", project="P1", payload_hash=digest, production_plan="PLAN1")
		self.documents[("Production Plan", "PLAN1")] = Doc(name="PLAN1")
		manufacturing = types.ModuleType("erpnext_ui.manufacturing")
		manufacturing.warehouse = Mock()
		with patch.dict(sys.modules, {"erpnext_ui.manufacturing": manufacturing}), patch.object(self.module, "create_documents") as create:
			result = self.module.create_direct_plan("P1", "SO1", "ROW1", 5, "RAW", "FG-WH", "2026-12-12", key)
		self.assertEqual(result, {"name": "PLAN1"})
		create.assert_not_called()

	def test_create_endpoint_rejects_sales_order_from_another_project(self):
		self.frappe.db.exists = Mock(return_value=False)
		self.frappe.session = types.SimpleNamespace(user="operator")
		self.documents[("Sales Order", "SO1")] = Doc(name="SO1", company="C1", project="OTHER", docstatus=1, status="To Deliver", items=[])
		manufacturing = types.ModuleType("erpnext_ui.manufacturing")
		manufacturing.warehouse = Mock()
		with patch.dict(sys.modules, {"erpnext_ui.manufacturing": manufacturing}), patch.object(self.module, "create_documents") as create:
			with self.assertRaisesRegex(ValueError, "sales order"):
				self.module.create_direct_plan("P1", "SO1", "ROW1", 5, "RAW", "FG-WH", "2026-12-12", "84b84cc4-f37b-494e-95e1-35d2e101ad23")
		create.assert_not_called()

	def test_create_endpoint_links_sales_order_and_records_retry_key(self):
		self.frappe.db.exists = Mock(return_value=False)
		self.frappe.session = types.SimpleNamespace(user="operator")
		line = types.SimpleNamespace(name="ROW1", item_code="FG", stock_qty=10)
		self.documents[("Sales Order", "SO1")] = types.SimpleNamespace(name="SO1", company="C1", project="P1", docstatus=1, status="To Deliver", items=[line], check_permission=Mock())
		original_get_doc = self.frappe.get_doc
		record = types.SimpleNamespace(insert=Mock())
		self.frappe.get_doc = Mock(side_effect=lambda dt, name=None: record if isinstance(dt, dict) else original_get_doc(dt, name))
		manufacturing = types.ModuleType("erpnext_ui.manufacturing")
		manufacturing.warehouse = Mock()
		plan = types.SimpleNamespace(name="PLAN1", po_items=[types.SimpleNamespace(bom_no="BOM1")])
		with patch.dict(sys.modules, {"erpnext_ui.manufacturing": manufacturing}), patch.object(self.module, "create_documents", return_value=plan) as create:
			result = self.module.create_direct_plan("P1", "SO1", "ROW1", 5, "RAW", "FG-WH", "2026-12-12", "84b84cc4-f37b-494e-95e1-35d2e101ad23")
		self.assertEqual(result, {"name": "PLAN1"})
		create.assert_called_once_with("P1", "FG", 5.0, "RAW", "FG-WH", "2026-12-12", "SO1", "ROW1", {})
		record.insert.assert_called_once_with(ignore_permissions=True)

	def test_creation_options_strip_source_and_system_fields(self):
		options = self.module.creation_options({"company": "OTHER", "include_safety_stock": 1,
			"mr_items": [{"item_code": "RAW", "quantity": 2, "owner": "other"}]})
		self.assertEqual(options, {"include_safety_stock": 1, "mr_items": [{"item_code": "RAW", "quantity": 2}]})


if __name__ == "__main__":
	unittest.main()
