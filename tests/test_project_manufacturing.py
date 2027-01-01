"""Permission and project isolation checks without a running bench."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **_kwargs: lambda function: function
frappe.throw = Mock(side_effect=lambda message: (_ for _ in ()).throw(ValueError(message)))
frappe.has_permission = Mock(return_value=True)
frappe.get_doc = Mock()
frappe.get_list = Mock(return_value=[])
frappe.get_all = Mock(return_value=[])
frappe.new_doc = Mock()
frappe.db = Mock()
utils = types.ModuleType("frappe.utils")
utils.flt = lambda value: float(value or 0)
planner = types.ModuleType("erpnext.manufacturing.doctype.production_plan.production_plan")
planner.get_items_for_material_requests = Mock(return_value=[{"item_code": "RAW", "required_bom_qty": 6}])
mapper = types.ModuleType("erpnext.manufacturing.doctype.work_order.work_order")
mapper.make_stock_entry = Mock(return_value={"doctype": "Stock Entry"})
spec = importlib.util.spec_from_file_location(
	"manufacturing_under_test", Path(__file__).resolve().parents[1] / "erpnext_ui/manufacturing.py"
)
manufacturing = importlib.util.module_from_spec(spec)
modules = {"frappe": frappe, "frappe.utils": utils, planner.__name__: planner, mapper.__name__: mapper}
with patch.dict(sys.modules, modules):
	spec.loader.exec_module(manufacturing)


class Doc(dict):
	def __getattr__(self, key):
		return self.get(key)

	__setattr__ = dict.__setitem__

	def check_permission(self, permission):
		if self.get("deny"):
			raise PermissionError(permission)

	def append(self, key, value):
		self.setdefault(key, []).append(Doc(value))

	def set(self, key, value):
		self[key] = value

	def as_dict(self):
		return dict(self)


class ManufacturingTests(unittest.TestCase):
	def test_schedule_dates_prefill_unique_operations_without_overwriting_choices(self):
		order = Doc(operations=[Doc(operation="Weld", custom_operation_head="Weld"),
			Doc(operation="Cut", custom_operation_head="Cut", custom_preferred_start="2026-02-01 09:00:00")])
		schedule = Doc(schedule_items=[Doc(operation_head="Weld", start_date="2026-01-01", end_date="2026-01-02"),
			Doc(operation_head="Cut", start_date="2026-01-03", end_date="2026-01-03")])
		manufacturing.apply_schedule_dates(order, schedule)
		self.assertEqual(order.operations[0].custom_preferred_start, "2026-01-01 00:00:00")
		self.assertEqual(order.operations[0].custom_preferred_end, "2026-01-02 23:59:00")
		self.assertEqual(order.operations[1].custom_preferred_start, "2026-02-01 09:00:00")

	def test_schedule_dates_do_not_guess_when_operation_head_is_repeated(self):
		order = Doc(operations=[Doc(operation="Weld 1", custom_operation_head="Weld"), Doc(operation="Weld 2", custom_operation_head="Weld")])
		manufacturing.apply_schedule_dates(order, Doc(schedule_items=[Doc(operation_head="Weld", start_date="2026-01-01", end_date="2026-01-02")]))
		self.assertTrue(all(not row.get("custom_preferred_start") for row in order.operations))

	def test_schedule_source_selects_unique_bom_operations_and_hold_points(self):
		order = Doc(operations=[Doc(name="O1", operation="Cut", custom_operation_head="Cut", time_in_mins=20),
			Doc(name="O2", operation="Weld", custom_operation_head="Weld", time_in_mins=30)],
			custom_approval_rules=[Doc(operation_row="O1", approval_template="BOM-RULE")])
		schedule = Doc(schedule_items=[Doc(operation_head="Weld", approval_template="HOLD"), Doc(operation_head="Cut")])
		manufacturing.apply_planned_operations(order, schedule)
		self.assertEqual([row.name for row in order.operations], ["O2", "O1"])
		self.assertEqual([row.time_in_mins for row in order.operations], [30, 20])
		self.assertEqual([row.sequence_id for row in order.operations], [1, 2])
		self.assertEqual([(row.operation_row, row.approval_template) for row in order.custom_approval_rules], [("O2", "HOLD")])

	def test_schedule_duration_applies_once_and_direct_override_survives(self):
		planned = Doc(operation_head="Cut", start_date=3, end_date=4)
		schedule = Doc(schedule_items=[planned])
		planning = types.ModuleType("erpnext_ui.direct_planning")
		planning.planned_minutes = lambda station, days: station.hours * days * 60
		with patch.dict(sys.modules, {**modules, planning.__name__: planning}), patch.object(
			utils, "date_diff", lambda end, start: end - start, create=True
		), patch.object(manufacturing, "readable", return_value=Doc(hours=6)):
			for qty in (12, 1250.5):
				row = Doc(operation="Cut", custom_operation_head="Cut", workstation="A", time_in_mins=20 * qty)
				order = Doc(qty=qty, operations=[row])
				manufacturing.apply_planned_operations(order, schedule)
				self.assertEqual((row.time_in_mins, row.batch_size), (720, qty))
				row.time_in_mins = 240
				manufacturing.apply_planned_operations(order, schedule, {"Cut": 1})
				self.assertEqual(row.time_in_mins, 240)

	def test_direct_order_keeps_added_rows_and_omits_removed_hold_points(self):
		order = Doc(operations=[Doc(name=head, operation=head, custom_operation_head=head) for head in ("Cut", "Weld")])
		schedule = Doc(schedule_items=[Doc(operation_head="Drill", approval_template="Removed"),
			Doc(operation_head="Cut", approval_template="Keep")])
		manufacturing.apply_planned_operations(order, schedule, {"Cut": 2, "Weld": 1})
		self.assertEqual([row.operation for row in order.operations], ["Weld", "Cut"])
		self.assertEqual([rule.approval_template for rule in order.custom_approval_rules], ["Keep"])

	def test_direct_order_preserves_groups_and_dates_by_head(self):
		order = Doc(operations=[Doc(name=head, operation=head, custom_operation_head=head)
			for head in ("Cut", "Weld", "Drill")])
		schedule = Doc(schedule_items=[Doc(operation_head="Weld", start_date="2026-12-31"),
			Doc(operation_head="Cut"), Doc(operation_head="Drill")])
		manufacturing.apply_planned_operations(order, schedule, {"Cut": 1, "Drill": 1, "Weld": 2})
		manufacturing.apply_schedule_dates(order, schedule)
		self.assertEqual([(row.operation, row.sequence_id) for row in order.operations],
			[("Cut", 1), ("Drill", 1), ("Weld", 2)])
		self.assertEqual(order.operations[-1].custom_preferred_start, "2026-12-31 00:00:00")

	def test_schedule_source_rejects_missing_or_ambiguous_head_before_changing_order(self):
		for rows in ([], [Doc(name="A", operation="Weld", custom_operation_head="Weld"), Doc(name="B", operation="Weld2", custom_operation_head="Weld")]):
			order = Doc(operations=rows, custom_approval_rules=[Doc(operation_row="A")])
			with self.assertRaisesRegex(ValueError, "exactly one matching BOM operation"):
				manufacturing.apply_planned_operations(order, Doc(schedule_items=[Doc(operation_head="Weld")]))
			self.assertEqual(order.operations, rows)
			self.assertEqual(len(order.custom_approval_rules), 1)

	def test_schedule_source_copies_both_hold_points_to_the_same_operation(self):
		order = Doc(operations=[Doc(name="O1", operation="Weld", custom_operation_head="Weld")])
		schedule = Doc(schedule_items=[Doc(operation_head="Weld", before_start_template="START", after_work_template="END")])
		manufacturing.apply_planned_operations(order, schedule)
		self.assertEqual([(rule.operation_row, rule.approval_template) for rule in order.custom_approval_rules], [("O1", "START"), ("O1", "END")])

	def test_request_line_copies_only_exact_authorized_sales_line(self):
		request = types.SimpleNamespace(items=[Doc(name="MR-LINE", sales_order="SO", sales_order_item="SO-LINE")])
		plan = Doc(po_items=[Doc(material_request_item="MR-LINE", item_code="FG")])
		order = types.SimpleNamespace(name="SO", company="C1", project="P1", items=[Doc(name="SO-LINE", item_code="FG")])
		with patch.object(manufacturing, "readable", return_value=order):
			manufacturing.copy_request_sales_lines(plan, request, {"MR-LINE"}, "C1", "P1")
		self.assertEqual((plan.po_items[0].sales_order, plan.po_items[0].sales_order_item), ("SO", "SO-LINE"))

	def test_request_line_rejects_a_different_sales_item(self):
		request = types.SimpleNamespace(items=[Doc(name="MR-LINE", sales_order="SO", sales_order_item="SO-LINE")])
		plan = Doc(po_items=[Doc(material_request_item="MR-LINE", item_code="FG")])
		order = types.SimpleNamespace(name="SO", company="C1", project="P1", items=[Doc(name="SO-LINE", item_code="OTHER")])
		with patch.object(manufacturing, "readable", return_value=order), self.assertRaisesRegex(ValueError, "does not match"):
			manufacturing.copy_request_sales_lines(plan, request, {"MR-LINE"}, "C1", "P1")

	def setUp(self):
		self.project = Doc(name="P1", company="C1")
		self.bom = Doc(name="B1", project="P1", company="C1", docstatus=1, is_active=1, item="FG", uom="Nos")
		self.plan = Doc(po_items=[])
		self.wo = Doc(
			name="WO1",
			company="C1",
			docstatus=1,
			status="Not Started",
			qty=10,
			material_transferred_for_manufacturing=4,
			skip_transfer=0,
		)
		frappe.get_doc.side_effect = lambda dt, name: {
			"Project": self.project,
			"BOM": self.bom,
			"Warehouse": Doc(company="C1", is_group=0, disabled=0),
			"Work Order": self.wo,
		}[dt]
		frappe.new_doc.return_value = self.plan
		frappe.get_list.return_value = []
		frappe.get_all.return_value = []
		frappe.db.exists.return_value = False
		frappe.db.get_value.return_value = None
		mapper.make_stock_entry.reset_mock()
		self.modules = patch.dict(sys.modules, modules)
		self.modules.start()
		self.addCleanup(self.modules.stop)

	def preview(self, **kwargs):
		return manufacturing.prepare_plan(
			"P1", kwargs.get("source", "BOM"), "B1", kwargs.get("qty", 2), "RAW", "FG", "2026-11-17 10:00:00"
		)

	def test_bom_preview_scales_finished_quantity_and_includes_raw_requirements(self):
		result = self.preview()
		self.assertEqual(result["po_items"][0].planned_qty, 2)
		self.assertEqual(result["po_items"][0].warehouse, "FG")
		self.assertEqual(result["mr_items"][0]["required_bom_qty"], 6)

	def test_warehouse_defaults_only_include_accessible_active_company_leaves(self):
		values = {"default_warehouse": "RAW", "default_wip_warehouse": "WIP", "default_fg_warehouse": "FG"}
		rows = {"RAW": Doc(company="C1", is_group=0, disabled=0), "WIP": Doc(company="C1", is_group=0, disabled=0), "FG": Doc(company="OTHER", is_group=0, disabled=0)}
		with patch.object(frappe.db, "get_single_value", side_effect=lambda dt, field: values[field]), patch.object(frappe.db, "get_value", side_effect=lambda dt, name, fields, as_dict: rows[name]), patch.object(frappe, "has_permission", side_effect=lambda dt, action, name: name != "WIP"):
			self.assertEqual(manufacturing.warehouse_defaults("C1"), {"source": "RAW", "wip": "", "fg": ""})

	def test_warehouse_defaults_reject_groups_and_disabled(self):
		values = {"default_warehouse": "GROUP", "default_wip_warehouse": "DISABLED", "default_fg_warehouse": "FG"}
		rows = {"GROUP": Doc(company="C1", is_group=1, disabled=0), "DISABLED": Doc(company="C1", is_group=0, disabled=1), "FG": Doc(company="C1", is_group=0, disabled=0)}
		with patch.object(frappe.db, "get_single_value", side_effect=lambda dt, field: values[field]), patch.object(frappe.db, "get_value", side_effect=lambda dt, name, fields, as_dict: rows[name]), patch.object(frappe, "has_permission", return_value=True):
			self.assertEqual(manufacturing.warehouse_defaults("C1"), {"source": "", "wip": "", "fg": "FG"})

	def test_workspace_lists_cancelled_orders_only_in_complete_project_list(self):
		orders = {"WO1": Doc(name="WO1", docstatus=1), "WO2": Doc(name="WO2", docstatus=2)}
		original = frappe.get_doc.side_effect
		frappe.get_doc.side_effect = lambda dt, name: orders[name] if dt == "Work Order" else original(dt, name)
		def get_list(doctype, filters=None, **kwargs):
			if doctype != "Work Order":
				return []
			return [Doc(name="WO1")] if "docstatus" in filters else [Doc(name="WO1"), Doc(name="WO2")]
		frappe.get_list.side_effect = get_list
		self.addCleanup(lambda: setattr(frappe.get_list, "side_effect", None))
		result = manufacturing.workspace("P1")
		self.assertEqual([row["name"] for row in result["work_orders"]], ["WO1"])
		self.assertEqual([row["name"] for row in result["all_work_orders"]], ["WO1", "WO2"])

	def test_planning_mode_defaults_to_bom_without_a_company_setting(self):
		self.assertEqual(manufacturing.planning_mode("C1"), "BOM-based")
		frappe.db.get_value.assert_called_with("UI Manufacturing Planning Settings", {"company": "C1"}, "planning_mode")

	def test_direct_mode_cannot_silently_use_bom_workflow(self):
		frappe.db.get_value.return_value = "Direct planning"
		with self.assertRaisesRegex(ValueError, "not available"):
			self.preview()

	def test_direct_mode_is_returned_to_workspace(self):
		frappe.db.get_value.return_value = "Direct planning"
		self.assertEqual(manufacturing.planning_mode("C1"), "Direct planning")

	def test_workspace_returns_mode_for_the_project_company(self):
		with patch.object(manufacturing, "planning_mode", return_value="BOM-based") as mode:
			self.assertEqual(manufacturing.workspace("P1")["planning_mode"], "BOM-based")
			mode.assert_called_once_with("C1")

	def test_multiple_boms_are_rejected(self):
		with patch.object(frappe, "parse_json", lambda value: value, create=True):
			with self.assertRaisesRegex(ValueError, "only one BOM"):
				manufacturing.prepare_plan("P1", "BOM", None, 1, "RAW", "FG", "2026-11-17",
					[{"bom": "B1", "qty": 2}, {"bom": "B2", "qty": 3}])

	def test_duplicate_bom_is_rejected(self):
		with patch.object(frappe, "parse_json", lambda value: value, create=True):
			with self.assertRaisesRegex(ValueError, "only one BOM"):
				manufacturing.prepare_plan("P1", "BOM", None, 1, "RAW", "FG", "2026-11-17",
					[{"bom": "B1", "qty": 1}, {"bom": "B1", "qty": 2}])

	def test_request_with_multiple_boms_is_rejected(self):
		items = [Doc(name="ROW1", project="P1", qty=1, ordered_qty=0, conversion_factor=1),
			Doc(name="ROW2", project="P1", qty=1, ordered_qty=0, conversion_factor=1)]
		request = types.SimpleNamespace(name="MR1", company="C1", docstatus=1,
			material_request_type="Manufacture", items=items, check_permission=Mock())
		original = frappe.get_doc.side_effect
		frappe.get_doc.side_effect = lambda dt, name: request if dt == "Material Request" else original(dt, name)
		self.plan.get_items = Mock(side_effect=lambda: self.plan.po_items.extend([
			Doc(material_request_item="ROW1", bom_no="B1"), Doc(material_request_item="ROW2", bom_no="B2")]))
		with self.assertRaisesRegex(ValueError, "only one BOM"):
			manufacturing.prepare_plan("P1", "Material Request", "MR1", 1, "RAW", "FG", "2026-11-17")

	def test_other_project_bom_rejected(self):
		self.bom.project = "P2"
		with self.assertRaisesRegex(ValueError, "project"):
			self.preview()

	def test_other_company_bom_rejected(self):
		self.bom.company = "C2"
		with self.assertRaisesRegex(ValueError, "company"):
			self.preview()

	def test_unsubmitted_bom_rejected(self):
		self.bom.docstatus = 0
		with self.assertRaises(ValueError):
			self.preview()

	def test_zero_quantity_rejected(self):
		with self.assertRaisesRegex(ValueError, "positive"):
			self.preview(qty=0)

	def test_material_request_uses_unique_project_bom_when_native_mapper_skips_item(self):
		item = Doc(name="MRI1", project="P1", item_code="FG", qty=5, ordered_qty=2,
			conversion_factor=2, warehouse="FG", description="Finished item")
		request = types.SimpleNamespace(name="MR1", company="C1", docstatus=1,
			material_request_type="Manufacture", items=[item], check_permission=Mock())
		original_get_doc = frappe.get_doc.side_effect
		frappe.get_doc.side_effect = lambda dt, name: request if dt == "Material Request" else original_get_doc(dt, name)
		frappe.get_list.return_value = [Doc(name="B1")]
		frappe._dict = Doc
		self.plan.get_items = Mock()
		self.plan.add_items = Mock(side_effect=lambda rows: self.plan.po_items.extend(
			Doc(material_request_item=row.name, bom_no=row.bom_no) for row in rows
		))
		self.plan.calculate_total_planned_qty = Mock()
		result = manufacturing.prepare_plan("P1", "Material Request", "MR1", 1, "RAW", "FG", "2026-11-17")
		row = self.plan.add_items.call_args.args[0][0]
		self.assertEqual((row.name, row.bom_no, row.pending_qty), ("MRI1", "B1", 6))
		self.assertEqual(result["po_items"][0].material_request_item, "MRI1")

	def test_request_preview_uses_selected_line_and_quantity(self):
		items = [Doc(name="ROW1", project="P1", qty=5, ordered_qty=1, conversion_factor=2),
			Doc(name="ROW2", project="P1", qty=3, ordered_qty=0, conversion_factor=1)]
		request = types.SimpleNamespace(name="MR1", company="C1", docstatus=1,
			material_request_type="Manufacture", items=items, check_permission=Mock())
		original = frappe.get_doc.side_effect
		frappe.get_doc.side_effect = lambda dt, name: request if dt == "Material Request" else original(dt, name)
		self.plan.get_items = Mock(side_effect=lambda: self.plan.po_items.extend([
			Doc(material_request_item="ROW1", bom_no="B1"), Doc(material_request_item="ROW2", bom_no="B2")]))
		self.plan.calculate_total_planned_qty = Mock()
		result = manufacturing.prepare_plan("P1", "Material Request", "MR1", 3, "RAW", "FG", "2026-11-17", request_item="ROW1")
		self.assertEqual([(row.material_request_item, row.planned_qty) for row in result["po_items"]], [("ROW1", 3)])

	def test_request_preview_rejects_quantity_above_outstanding(self):
		item = Doc(name="ROW1", project="P1", qty=5, ordered_qty=1, conversion_factor=2)
		request = types.SimpleNamespace(name="MR1", company="C1", docstatus=1,
			material_request_type="Manufacture", items=[item], check_permission=Mock())
		original = frappe.get_doc.side_effect
		frappe.get_doc.side_effect = lambda dt, name: request if dt == "Material Request" else original(dt, name)
		self.plan.get_items = Mock()
		with self.assertRaisesRegex(ValueError, "outstanding"):
			manufacturing.prepare_plan("P1", "Material Request", "MR1", 9, "RAW", "FG", "2026-11-17", request_item="ROW1")

	def test_document_read_permission_is_enforced(self):
		self.project.deny = True
		with self.assertRaises(PermissionError):
			self.preview()

	def test_warehouse_company_is_enforced(self):
		with patch.object(manufacturing, "readable", return_value=Doc(company="C2")):
			with self.assertRaisesRegex(ValueError, "company"):
				manufacturing.warehouse("OTHER", "C1")

	def test_transfer_only_maps_remaining_production_quantity(self):
		manufacturing.prepare_transfer("WO1")
		mapper.make_stock_entry.assert_called_once_with("WO1", "Material Transfer for Manufacture", qty=6)

	def test_manufacture_creates_native_draft_for_selected_quantity(self):
		entry = types.SimpleNamespace(name="STE-1", insert=Mock(), get=lambda key: [Doc(s_warehouse="WIP")] if key == "items" else None)
		mapper.make_stock_entry.return_value = entry
		self.assertEqual(manufacturing.prepare_manufacture("WO1", "2.5"), {"name": "STE-1", "existing": False})
		mapper.make_stock_entry.assert_called_once_with("WO1", "Manufacture", qty=2.5)
		entry.insert.assert_called_once()
		mapper.make_stock_entry.return_value = {"doctype": "Stock Entry"}

	def test_manufacture_without_raw_material_opens_unsaved_review(self):
		entry = types.SimpleNamespace(get=lambda key: [Doc(is_finished_item=1)] if key == "items" else None,
			as_dict=lambda: {"doctype": "Stock Entry", "items": [{"is_finished_item": 1}]}, insert=Mock())
		mapper.make_stock_entry.return_value = entry
		result = manufacturing.prepare_manufacture("WO1", 2)
		self.assertTrue(result["needs_material"])
		self.assertEqual(result["draft"]["doctype"], "Stock Entry")
		entry.insert.assert_not_called()
		mapper.make_stock_entry.return_value = {"doctype": "Stock Entry"}

	def test_consumption_prefill_uses_wip_and_copies_tracking_not_bundle(self):
		order = Doc(name="WO1", wip_warehouse="WIP")
		entry = Doc(items=[])
		transfer = Doc(items=[Doc(item_code="PLATE", qty=1, transfer_qty=1, uom="Nos", stock_uom="Nos", conversion_factor=1, t_warehouse="WIP", serial_and_batch_bundle="BUNDLE")])
		bundle = Doc(entries=[Doc(serial_no="PL-1", batch_no="B-1")])
		frappe.get_all.return_value = [Doc(name="STE-1", purpose="Material Transfer for Manufacture", is_return=0)]
		with patch.object(manufacturing, "readable", side_effect=lambda dt, name: transfer if dt == "Stock Entry" else bundle):
			self.assertTrue(manufacturing.prefill_transferred_consumption(order, entry))
		self.assertEqual((entry["items"][0].s_warehouse, entry["items"][0].serial_no, entry["items"][0].batch_no), ("WIP", "PL-1", "B-1"))
		self.assertNotIn("serial_and_batch_bundle", entry["items"][0])

	def test_consumption_prefill_refuses_prior_production(self):
		frappe.get_all.return_value = [Doc(name="STE-1", purpose="Manufacture")]
		entry = Doc(items=[])
		self.assertFalse(manufacturing.prefill_transferred_consumption(Doc(name="WO1", wip_warehouse="WIP"), entry))
		self.assertEqual(entry["items"], [])

	def test_manufacture_resumes_existing_draft_and_rejects_invalid_quantity(self):
		for qty in ("0", "11", "nan", "bad"):
			with self.subTest(qty=qty), self.assertRaises(ValueError):
				manufacturing.prepare_manufacture("WO1", qty)
		frappe.get_all.return_value = ["STE-DRAFT"]
		with patch.object(manufacturing, "readable", side_effect=lambda dt, name: self.wo if dt == "Work Order" else Doc(name=name)):
			self.assertEqual(manufacturing.prepare_manufacture("WO1", 2), {"name": "STE-DRAFT", "existing": True})
		mapper.make_stock_entry.assert_not_called()

	def test_transfer_maps_selected_quantity(self):
		manufacturing.prepare_transfer("WO1", "2.5")
		mapper.make_stock_entry.assert_called_once_with("WO1", "Material Transfer for Manufacture", qty=2.5)

	def test_tracking_options_are_scoped_to_work_order_material_and_warehouse(self):
		batch_module = types.ModuleType("erpnext.stock.doctype.batch.batch")
		batch_module.get_batch_qty = Mock(return_value=[Doc(batch_no="B1", qty=4), Doc(batch_no="B2", qty=0)])
		order = Doc(required_items=[Doc(item_code="RAW", source_warehouse="WH")])
		item = Doc(has_batch_no=1, has_serial_no=1)
		with patch.dict(sys.modules, {batch_module.__name__: batch_module}), patch.object(manufacturing, "readable", side_effect=lambda dt, name: {"Work Order": order, "Warehouse": Doc(), "Item": item}[dt]):
			frappe.get_list.return_value = [Doc(name="S1", batch_no="B1")]
			result = manufacturing.transfer_tracking_options("WO1", "RAW", "WH")
			self.assertEqual(result["batches"], [{"name": "B1", "qty": 4}])
			self.assertEqual(result["serials"][0].name, "S1")
			with self.assertRaisesRegex(ValueError, "belong"):
				manufacturing.transfer_tracking_options("WO1", "RAW", "OTHER")

	def test_transfer_shortages_combine_rows_for_same_item_and_warehouse(self):
		stock_utils = types.ModuleType("erpnext.stock.utils")
		stock_utils.get_stock_balance = Mock(return_value=3)
		mapped = Doc(items=[Doc(item_code="RAW", s_warehouse="WH", stock_uom="Kg", transfer_qty=2), Doc(item_code="RAW", s_warehouse="WH", stock_uom="Kg", transfer_qty=4)])
		with patch.dict(sys.modules, {stock_utils.__name__: stock_utils}), patch.object(manufacturing, "prepare_transfer", return_value=mapped):
			result = manufacturing.transfer_shortages("WO1", 2)
		self.assertEqual(result["shortages"], [{"item": "RAW", "warehouse": "WH", "uom": "Kg", "required": 6, "available": 3, "shortage": 3}])
		stock_utils.get_stock_balance.assert_called_once_with("RAW", "WH")

	def test_invalid_transfer_quantities_are_rejected(self):
		for qty in ("0", "-1", "7", "nan", "bad"):
			with self.subTest(qty=qty), self.assertRaises(ValueError):
				manufacturing.prepare_transfer("WO1", qty)
		mapper.make_stock_entry.assert_not_called()

	def test_completed_transfer_cannot_be_repeated(self):
		self.wo.material_transferred_for_manufacturing = 10
		with self.assertRaisesRegex(ValueError, "already been transferred"):
			manufacturing.prepare_transfer("WO1")
		mapper.make_stock_entry.assert_not_called()

	def test_draft_order_cannot_transfer(self):
		self.wo.docstatus = 0
		with self.assertRaisesRegex(ValueError, "submitted"):
			manufacturing.prepare_transfer("WO1")

	def test_existing_transfer_draft_is_resumed(self):
		frappe.get_list.return_value = [Doc(name="STE-DRAFT")]
		self.assertEqual(manufacturing.prepare_transfer("WO1"), {"existing_name": "STE-DRAFT"})
		mapper.make_stock_entry.assert_not_called()

	def test_work_order_creation_requires_submitted_plan(self):
		plan = Doc(name="PLAN1", project="P1", company="C1", docstatus=0)
		with patch.object(manufacturing, "readable", return_value=plan):
			with self.assertRaisesRegex(ValueError, "Submit"):
				manufacturing.make_orders("PLAN1", "RAW", "WIP", "FG")

	def test_existing_plan_orders_cannot_be_generated_again(self):
		plan = Doc(
			name="PLAN1", project="P1", company="C1", docstatus=1, reload=Mock(), make_work_order=Mock()
		)
		frappe.db.exists.return_value = True
		with (
			patch.object(manufacturing, "readable", return_value=plan),
			patch.object(manufacturing, "warehouse"),
		):
			with self.assertRaisesRegex(ValueError, "already has work orders"):
				manufacturing.make_orders("PLAN1", "RAW", "WIP", "FG")
		plan.make_work_order.assert_not_called()

	def test_wip_cannot_equal_source_warehouse(self):
		plan = Doc(name="PLAN1", project="P1", company="C1", docstatus=1)
		with (
			patch.object(manufacturing, "readable", return_value=plan),
			patch.object(manufacturing, "warehouse"),
		):
			with self.assertRaisesRegex(ValueError, "WIP must differ"):
				manufacturing.make_orders("PLAN1", "RAW", "RAW", "FG")


class ProjectJobStartTests(unittest.TestCase):
	def setUp(self):
		self.card = Doc(name="JC1", work_order="WO1", status="Open", reload=Mock())
		self.wo = Doc(
			name="WO1",
			project="P1",
			production_plan="PLAN1",
			skip_transfer=0,
			docstatus=1,
			status="Not Started",
			qty=10,
			material_transferred_for_manufacturing=0,
			required_items=[Doc(item_code="RAW")],
			transfer_material_against="Work Order",
			reload=Mock(),
		)
		self.stock = types.SimpleNamespace(items=[Doc(item_code="RAW")], insert=Mock(), submit=Mock())
		self.item = Doc(has_serial_no=0, has_batch_no=0)
		self.workflow = types.ModuleType("frappe.model.workflow")
		self.workflow.get_workflow_name = Mock(return_value=None)
		self.job_module = types.ModuleType("erpnext.manufacturing.doctype.job_card.job_card")
		self.job_module.make_time_log = Mock()
		frappe._dict = Doc
		frappe.parse_json = lambda value: value
		frappe.get_doc.side_effect = lambda dt, name=None: (
			self.stock
			if isinstance(dt, dict)
			else {"Job Card": self.card, "Work Order": self.wo, "Project": Doc(), "Item": self.item}[dt]
		)
		frappe.db.exists.return_value = False
		frappe.get_all.reset_mock(return_value=True, side_effect=True)
		frappe.get_all.return_value = []
		frappe.has_permission.side_effect = None
		self.context = patch.dict(
			sys.modules,
			{**modules, self.workflow.__name__: self.workflow, self.job_module.__name__: self.job_module},
		)
		self.context.start()
		self.addCleanup(self.context.stop)

	def start(self):
		manufacturing.start_job({"job_card_id": "JC1", "status": "Work In Progress"})

	def test_job_start_requires_reviewed_transfer(self):
		with self.assertRaisesRegex(ValueError, "Review and submit"):
			self.start()
		self.stock.insert.assert_not_called()
		self.stock.submit.assert_not_called()
		self.job_module.make_time_log.assert_not_called()

	def test_direct_placeholder_only_can_start_without_transfer(self):
		self.wo.bom_no = "DIRECT-BOM"
		self.wo.required_items = [Doc(item_code="SERVICE")]
		frappe.db.exists.return_value = True
		frappe.get_all.return_value = [Doc(item_code="SERVICE", include_item_in_manufacturing=0)]
		frappe.db.get_value.side_effect = lambda doctype, *args, **kwargs: 0 if doctype == "Item" else None
		self.addCleanup(lambda: setattr(frappe.db.get_value, "side_effect", None))
		self.start()
		self.job_module.make_time_log.assert_called_once()
		self.stock.insert.assert_not_called()

	def test_unmarked_non_stock_item_is_not_exempt(self):
		self.wo.bom_no = "MANUAL-BOM"
		self.wo.required_items = [Doc(item_code="SERVICE")]
		frappe.db.exists.return_value = False
		with self.assertRaisesRegex(ValueError, "Review and submit"):
			self.start()
		frappe.get_all.assert_not_called()

	def test_unknown_placeholder_stock_status_fails_closed(self):
		self.wo.bom_no = "DIRECT-BOM"
		self.wo.required_items = [Doc(item_code="SERVICE")]
		frappe.db.exists.return_value = True
		frappe.get_all.return_value = [Doc(item_code="SERVICE", include_item_in_manufacturing=0)]
		frappe.db.get_value.return_value = None
		with self.assertRaisesRegex(ValueError, "Review and submit"):
			self.start()

	def test_direct_order_with_real_material_still_requires_transfer(self):
		self.wo.bom_no = "DIRECT-BOM"
		self.wo.required_items = [Doc(item_code="SERVICE"), Doc(item_code="RAW")]
		frappe.db.exists.return_value = True
		frappe.get_all.return_value = [Doc(item_code="SERVICE", include_item_in_manufacturing=0)]
		frappe.db.get_value.side_effect = lambda doctype, *args, **kwargs: 0 if doctype == "Item" else None
		self.addCleanup(lambda: setattr(frappe.db.get_value, "side_effect", None))
		with self.assertRaisesRegex(ValueError, "Review and submit"):
			self.start()
		self.job_module.make_time_log.assert_not_called()

	def test_unverified_or_stock_placeholder_still_requires_transfer(self):
		self.wo.bom_no = "DIRECT-BOM"
		self.wo.required_items = [Doc(item_code="SERVICE")]
		frappe.db.exists.return_value = True
		frappe.get_all.return_value = [Doc(item_code="SERVICE", include_item_in_manufacturing=0)]
		frappe.db.get_value.side_effect = lambda doctype, *args, **kwargs: 1 if doctype == "Item" else None
		self.addCleanup(lambda: setattr(frappe.db.get_value, "side_effect", None))
		with self.assertRaisesRegex(ValueError, "Review and submit"):
			self.start()

	def test_partial_transfer_can_start_without_automatic_transfer(self):
		self.wo.material_transferred_for_manufacturing = 2
		self.start()
		self.stock.insert.assert_not_called()
		self.job_module.make_time_log.assert_called_once()

	def test_already_transferred_order_is_not_transferred_again(self):
		self.wo.material_transferred_for_manufacturing = 10
		self.start()
		self.stock.insert.assert_not_called()
		self.job_module.make_time_log.assert_called_once()

	def test_running_job_cannot_start_again(self):
		self.card.status = "Work In Progress"
		with self.assertRaisesRegex(ValueError, "already running"):
			self.start()
		self.stock.insert.assert_not_called()


class JobMaterialRequestTests(unittest.TestCase):
	def setUp(self):
		self.card = Doc(name="JC1", work_order="WO1", project="P1", docstatus=0, status="Open")
		self.order = Doc(name="WO1", project="P1", company="C1", wip_warehouse="WIP", docstatus=1, status="In Process")
		self.item = Doc(name="RAW", stock_uom="Kg", is_stock_item=1, disabled=0, has_variants=0)
		self.request = Doc(name="MR1")
		self.request.insert = Mock()
		self.request.submit = Mock()
		frappe.new_doc.return_value = self.request
		self.meta_patch = patch.object(frappe, "get_meta", create=True, return_value=Mock(has_field=Mock(return_value=True)))
		self.meta_patch.start()
		self.addCleanup(self.meta_patch.stop)
		frappe.has_permission.reset_mock()
		self.utils_patch = patch.dict(sys.modules, {"frappe.utils": utils})
		self.utils_patch.start()
		self.addCleanup(self.utils_patch.stop)
		utils.getdate = lambda value: value
		utils.nowdate = lambda: "2026-12-04"

	def run_request(self, qty=2):
		docs = {"Job Card": self.card, "Work Order": self.order, "Item": self.item}
		with patch.object(manufacturing, "readable", side_effect=lambda dt, name: docs[dt]), patch.object(manufacturing, "warehouse", side_effect=lambda name, company: name):
			return manufacturing.request_job_material("JC1", "RAW", qty, "STORE", "2026-12-05")

	def test_request_transfers_to_wip_with_traceable_context(self):
		self.assertEqual(self.run_request(), {"name": "MR1"})
		self.assertEqual(self.request.custom_store_job_card, "JC1")
		self.assertEqual(self.request.custom_store_work_order, "WO1")
		self.assertEqual(self.request.material_request_type, "Material Transfer")
		self.assertEqual(self.request["items"][0]["warehouse"], "WIP")
		self.assertEqual(self.request["items"][0]["project"], "P1")
		self.assertIsNone(self.request.get("job_card"))
		self.request.insert.assert_called_once()
		self.request.submit.assert_called_once()

	def test_invalid_quantity_and_finished_card_do_not_submit(self):
		for qty in (0, -1, "nan", "inf"):
			with self.assertRaises(ValueError):
				self.run_request(qty)
		self.card.status = "Completed"
		with self.assertRaises(ValueError):
			self.run_request()
		self.request.insert.assert_not_called()

	def test_same_warehouse_is_rejected(self):
		self.order.wip_warehouse = "STORE"
		with self.assertRaises(ValueError):
			self.run_request()
		self.request.insert.assert_not_called()


if __name__ == "__main__":
	unittest.main()
