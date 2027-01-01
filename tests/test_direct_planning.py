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
		self.line = Doc(name="ROW1", parent="SO1", item_code="FG", qty=10, uom="Nos",
			stock_qty=10, stock_uom="Nos", conversion_factor=1)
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
		bom = self.module.prepare_bom("P1", self.line, 5)
		self.assertEqual((bom.company, bom.project, bom.item, bom.currency), ("C1", "P1", "FG", "INR"))
		self.assertEqual((bom.quantity, bom.is_default), (5, 0))
		self.assertEqual((bom["items"][0]["item_code"], bom["items"][0]["rate"]), ("SERVICE", 0))
		self.assertEqual(bom["items"][0]["include_item_in_manufacturing"], 0)

	def test_full_and_partial_output_stays_in_stock_units(self):
		for stock, sold, factor, partial in (("Nos", "Nos", 1, 3), ("Kg", "Kg", 1, 4.25),
			("Kg", "Nos", 12.5, 37.5), ("Nos", "Box", 6, 12)):
			self.item.stock_uom = stock
			self.line.update(uom=sold, stock_uom=stock, conversion_factor=factor, stock_qty=10 * factor)
			for selected in (self.line.stock_qty, partial):
				self.frappe.new_doc.return_value = Doc()
				bom = self.module.prepare_bom("P1", self.line, selected)
				self.assertEqual((bom.quantity, bom.uom), (selected, stock))
				self.assertEqual((self.line.uom, self.line.conversion_factor), (sold, factor))
				self.assertEqual(bom["items"][0]["conversion_factor"], 1)

	def test_rejects_stale_stock_unit_or_invalid_factor(self):
		self.line.stock_uom = "Kg"
		with self.assertRaisesRegex(ValueError, "stock UOM"):
			self.module.prepare_bom("P1", self.line, 5)
		self.line.stock_uom = "Nos"
		for factor in (0, -1, 2, float("nan")):
			self.line.conversion_factor = factor
			with self.assertRaisesRegex(ValueError, "conversion factor"):
				self.module.prepare_bom("P1", self.line, 5)

	def test_operation_plan_controls_membership_and_parallel_groups(self):
		self.frappe.get_list = Mock(return_value=[Doc(name="Cut", custom_operation_head="C"),
			Doc(name="Drill", custom_operation_head="D")])
		schedule = Doc(schedule_items=[Doc(operation_head="D"), Doc(operation_head="C")])
		self.documents["Routing", "R"] = Doc(operations=[Doc(operation="Paint"),
			Doc(operation="Cut", workstation="A", time_in_mins=12, batch_size=3, hour_rate=100)])
		self.documents["Workstation", "A"] = Doc(hour_rate=90)
		self.documents["Workstation", "B"] = Doc(hour_rate=80)
		defaults = self.module.operation_defaults(schedule, "R")
		self.assertEqual([row["operation"] for row in defaults], ["Drill", "Cut"])
		drill, cut = defaults
		self.assertIsNone(drill["workstation"])
		with self.assertRaisesRegex(ValueError, "workstation"):
			self.module.confirmed_operations(defaults, defaults)
		rows = [dict(cut, sequence_id=1), dict(drill, workstation="B", time_in_mins=25, hour_rate=1)]
		result = self.module.confirmed_operations(defaults, rows)
		self.assertEqual([(r["operation"], r["sequence_id"], r["hour_rate"], r["batch_size"]) for r in result],
			[("Cut", 1, 100, 3), ("Drill", 1, 80, 1)])
		for invalid in ([cut, cut], [drill], [rows[0], rows[0]], [rows[0], dict(rows[1], sequence_id=3)]):
			with self.assertRaises(ValueError):
				self.module.confirmed_operations(defaults, invalid)
		self.frappe.get_list.return_value.append(Doc(name="Saw", custom_operation_head="C"))
		ambiguous = self.module.operation_defaults(schedule, "R")
		self.assertEqual([op["operation"] for op in ambiguous[1]["choices"]], ["Cut", "Saw"])
		self.assertIsNone(ambiguous[1]["operation"])

	def test_schedule_days_use_selected_shift_and_fixed_time(self):
		self.frappe.get_list = Mock(return_value=[Doc(name="Cut", custom_operation_head="C", workstation="A")])
		self.documents["Routing", "R"] = Doc(operations=[Doc(operation="Cut", workstation="B", hour_rate=99)])
		self.documents["Workstation", "B"] = Doc(working_hours=[1], total_working_hours=6, hour_rate=20)
		self.documents["Workstation", "A"] = Doc(working_hours=[], hour_rate=10)
		item = Doc(operation_head="C", start_date=3, end_date=3)
		utils = types.ModuleType("frappe.utils")
		utils.date_diff = lambda end, start: end - start
		with patch.dict(sys.modules, {"frappe.utils": utils}):
			defaults = self.module.operation_defaults(Doc(schedule_items=[item]), "R")
			self.assertEqual((defaults[0]["estimated_days"], defaults[0]["workstation"]), (1, "A"))
			item.end_date = 5
			self.assertEqual(self.module.operation_defaults(Doc(schedule_items=[item]), None)[0]["estimated_days"], 3)
		row = dict(defaults[0], workstation="B", estimated_days=1.25)
		op = self.module.confirmed_operations(defaults, [row])[0]
		self.assertEqual((op["fixed_time"], op["time_in_mins"], op["hour_rate"]), (1, 450, 20))
		self.assertNotIn("estimated_days", op)
		self.assertEqual(self.module.confirmed_operations(defaults, defaults)[0]["time_in_mins"], 1440)
		for invalid in (0, -1, float("nan"), None):
			with self.assertRaises(ValueError):
				self.module.confirmed_operations(defaults, [dict(row, estimated_days=invalid)])

	def test_missing_mapping_allows_only_accessible_unassigned_operations(self):
		self.frappe.get_list = Mock(side_effect=[[], [Doc(name="UT")]])
		self.documents["Routing", "R"] = Doc(operations=[Doc(operation="UT", workstation="A", time_in_mins=15)])
		self.documents["Workstation", "A"] = Doc(hour_rate=50)
		head = "Inspection-UT Of butt joints (Cover & Bottom Up)"
		schedule = Doc(schedule_items=[Doc(operation_head=head)])
		defaults = self.module.operation_defaults(schedule, "R")
		self.assertTrue(defaults[0]["unmapped"])
		choice = defaults[0]["choices"][0]
		self.assertEqual(choice["time_in_mins"], 15)
		row = dict(choice, custom_operation_head=head, sequence_id=1)
		result = self.module.confirmed_operations(defaults, [row])
		self.assertEqual(result[0]["custom_operation_head"], head)
		self.assertNotIn("choices", result[0])
		with self.assertRaisesRegex(ValueError, "mapping changed"):
			self.module.confirmed_operations(defaults, [dict(row, operation="Other")])
		self.frappe.get_list = Mock(return_value=[])
		self.assertEqual(self.module.operation_defaults(schedule, None)[0]["choices"], [])

	def test_edit_membership_revalidates_added_operation_and_allows_omissions(self):
		cut = Doc(name="Cut", custom_operation_head="C")
		weld = Doc(name="Weld", custom_operation_head="W")
		self.frappe.get_list = Mock(side_effect=[[cut], [cut, weld]])
		self.documents["Workstation", "A"] = Doc(hour_rate=50)
		self.documents["Routing", "R"] = Doc(operations=[Doc(operation="Weld", workstation="A", time_in_mins=20)])
		catalog = []
		defaults = self.module.operation_defaults(Doc(schedule_items=[Doc(operation_head="C")]), "R", catalog)
		self.assertEqual([row["operation"] for row in catalog], ["Weld"])
		row = dict(catalog[0], sequence_id=1)
		self.assertEqual(self.module.confirmed_operations(defaults, [row], catalog)[0]["operation"], "Weld")
		for invalid in ([], [dict(row, operation="Hidden")], [dict(row, custom_operation_head="C")], [row, row]):
			with self.assertRaises(ValueError):
				self.module.confirmed_operations(defaults, invalid, catalog)

	def test_stock_placeholder_is_rejected(self):
		self.placeholder.is_stock_item = 1
		with self.assertRaisesRegex(ValueError, "non-stock"):
			self.module.prepare_bom("P1", self.line, 5)

	def test_wrong_company_configuration_is_rejected(self):
		self.settings.company = "C2"
		with self.assertRaisesRegex(ValueError, "not configured"):
			self.module.prepare_bom("P1", self.line, 5)

	def test_placeholder_guard_rejects_native_rate_and_inclusion_changes(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		self.module.validate_placeholder(bom, "SERVICE")
		bom["items"][0]["rate"] = 12
		with self.assertRaisesRegex(ValueError, "zero cost"):
			self.module.validate_placeholder(bom, "SERVICE")
		bom["items"][0]["rate"] = 0
		bom["items"][0]["include_item_in_manufacturing"] = 1
		with self.assertRaisesRegex(ValueError, "cannot be transferred"):
			self.module.validate_placeholder(bom, "SERVICE")

	def test_placeholder_guard_rejects_additional_material(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom["items"].append({"item_code": "RAW"})
		with self.assertRaisesRegex(ValueError, "only the configured"):
			self.module.validate_placeholder(bom, "SERVICE")

	def test_generated_placeholder_restores_non_stock_settings_after_item_fetch(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom.flags.direct_planning_placeholder = "SERVICE"
		bom["items"][0].update({"include_item_in_manufacturing": 1, "do_not_explode": 0, "bom_no": "CHILD"})
		self.module.normalize_generated_placeholder(bom)
		self.module.validate_placeholder(bom, "SERVICE")
		self.assertEqual(bom["items"][0]["do_not_explode"], 1)
		self.assertIsNone(bom["items"][0]["bom_no"])

	def test_regular_bom_is_not_changed_by_placeholder_hook(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom["items"][0]["include_item_in_manufacturing"] = 1
		self.module.normalize_generated_placeholder(bom)
		self.assertEqual(bom["items"][0]["include_item_in_manufacturing"], 1)

	def test_placeholder_guard_accepts_string_zero_from_frappe(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom["items"][0]["include_item_in_manufacturing"] = "0"
		self.module.validate_placeholder(bom, "SERVICE")

	def test_plan_draft_preserves_user_quantity_and_checks_warehouses(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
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
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom.update({"name": "B1", "docstatus": 1, "project": "OTHER"})
		self.documents[("BOM", "B1")] = bom
		manufacturing = types.ModuleType("erpnext_ui.manufacturing")
		manufacturing.warehouse = Mock()
		with patch.dict(sys.modules, {"erpnext_ui.manufacturing": manufacturing}):
			with self.assertRaisesRegex(ValueError, "project and company"):
				self.module.prepare_plan("P1", "B1", 1, "RAW", "FINISHED", "2026-12-12")

	def test_create_documents_checks_placeholder_after_insert_and_submit(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom.name = "B1"
		bom.insert = Mock()
		bom.submit = Mock()
		plan = Doc(insert=Mock(), po_items=[Doc()])
		with patch.object(self.module, "prepare_bom", return_value=bom), patch.object(self.module, "prepare_plan", return_value=plan) as prepare, patch.object(self.module, "validate_placeholder") as validate:
			result = self.module.create_documents("P1", self.line, 5, "RAW", "FINISHED", "2026-12-12")
		self.assertIs(result, plan)
		bom.insert.assert_called_once()
		bom.submit.assert_called_once()
		self.assertEqual(validate.call_count, 2)
		prepare.assert_called_once_with("P1", "B1", 5, "RAW", "FINISHED", "2026-12-12")
		plan.insert.assert_called_once()

	def test_direct_bom_uses_only_confirmed_operations(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom.update(name="B1", routing="R", insert=Mock(), submit=Mock())
		plan = Doc(insert=Mock(), po_items=[Doc()])
		self.documents["Workstation", "A"] = Doc(hour_rate=50)
		self.documents["Routing", "R"] = Doc(operations=[Doc(operation="Unplanned")])
		self.frappe.get_list = Mock(return_value=[Doc(name="Cut", custom_operation_head="C")])
		planning = types.ModuleType("erpnext_ui.operation_planning")
		planning.validate_selected_schedule = Mock(return_value=Doc(schedule_items=[Doc(operation_head="C")]))
		rows = [dict(operation="Cut", custom_operation_head="C", workstation="A", time_in_mins=8, sequence_id=1)]
		with patch.dict(sys.modules, {"erpnext_ui.operation_planning": planning}), patch.object(
			self.module, "prepare_bom", return_value=bom), patch.object(self.module, "prepare_plan", return_value=plan):
			self.module.create_documents("P1", self.line, 5, "RAW", "FINISHED", "2026-12-12",
				operation_plan="SCH", operation_source="Operation Plan", operation_rows=rows)
		self.assertIsNone(bom.routing)
		self.assertEqual((bom.operations[0]["fixed_time"], bom.operations[0]["time_in_mins"]), (1, 8))
		self.assertEqual([row["operation"] for row in bom.operations], ["Cut"])
		self.assertEqual(plan.po_items[0].custom_operation_schedule_plan, "SCH")
		bom.submit.assert_called_once()

	def test_create_documents_handles_item_fetch_on_insert_and_submit(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom.name = "B1"
		def validate_after_fetch():
			bom["items"][0]["include_item_in_manufacturing"] = 1
			self.module.normalize_generated_placeholder(bom)
		bom.insert = Mock(side_effect=validate_after_fetch)
		bom.submit = Mock(side_effect=validate_after_fetch)
		plan = Doc(insert=Mock(), po_items=[Doc()])
		with patch.object(self.module, "prepare_bom", return_value=bom), patch.object(self.module, "prepare_plan", return_value=plan):
			self.module.create_documents("P1", self.line, 5, "RAW", "FG-WH", "2026-12-12")
		self.assertEqual(bom["items"][0]["include_item_in_manufacturing"], 0)
		self.assertIsNone(bom.flags.get("direct_planning_placeholder"))
		plan.insert.assert_called_once()

	def test_create_documents_fails_if_validation_changes_placeholder_rate(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom.name = "B1"
		bom.insert = Mock(side_effect=lambda: bom["items"][0].update({"rate": 42}))
		bom.submit = Mock()
		with patch.object(self.module, "prepare_bom", return_value=bom):
			with self.assertRaisesRegex(ValueError, "zero cost"):
				self.module.create_documents("P1", self.line, 5, "RAW", "FINISHED", "2026-12-12")
		bom.submit.assert_not_called()

	def test_create_documents_persists_selected_material_options(self):
		bom = self.module.prepare_bom("P1", self.line, 5)
		bom.name = "B1"
		bom.insert = Mock()
		bom.submit = Mock()
		plan = Doc(insert=Mock(), po_items=[Doc()])
		options = {"include_safety_stock": 1, "mr_items": [{"item_code": "RAW", "quantity": 2}]}
		with patch.object(self.module, "prepare_bom", return_value=bom), patch.object(self.module, "prepare_plan", return_value=plan):
			self.module.create_documents("P1", self.line, 5, "RAW", "FG-WH", "2026-12-12", options=options)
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
		line = self.line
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
		create.assert_called_once_with("P1", line, 5.0, "RAW", "FG-WH", "2026-12-12", {},
			operation_plan=None, operation_source=None, operation_rows=None)
		record.insert.assert_called_once_with(ignore_permissions=True)

	def test_creation_options_strip_source_and_system_fields(self):
		options = self.module.creation_options({"company": "OTHER", "include_safety_stock": 1,
			"mr_items": [{"item_code": "RAW", "quantity": 2, "owner": "other"}]})
		self.assertEqual(options, {"include_safety_stock": 1, "mr_items": [{"item_code": "RAW", "quantity": 2}]})


if __name__ == "__main__":
	unittest.main()
