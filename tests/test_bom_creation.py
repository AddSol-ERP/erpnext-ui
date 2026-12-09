"""Draft preparation must isolate source documents and enforce source access."""

import importlib.util
import json
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Doc(dict):
	def __getattr__(self, key):
		return self.get(key)

	def __setattr__(self, key, value):
		self[key] = value

	def set(self, key, value):
		self[key] = value

	def append(self, key, value):
		self.setdefault(key, []).append(value)

	def check_permission(self, kind):
		if self.get("denied"):
			raise PermissionError(kind)

	def as_dict(self):
		return dict(self)


class BomCreationTests(unittest.TestCase):
	def test_template_hides_finished_item_and_transaction_currency(self):
		path = Path(__file__).resolve().parents[1] / "erpnext_ui/addsol_erpnext_ui/doctype/ui_bom_template/ui_bom_template.json"
		fields = {field["fieldname"]: field for field in json.loads(path.read_text())["fields"]}
		for name in ("item", "uom", "currency", "conversion_rate"):
			self.assertTrue(fields[name].get("hidden"), name)
		self.assertFalse(fields["quantity"].get("hidden"))

	def setUp(self):
		self.project = Doc(name="PROJECT", company="ACME")
		self.source = Doc(
			company="ACME",
			docstatus=1,
			enabled=1,
			item="FG",
			quantity=2,
			items=[Doc(name="OLD-ROW", parent="SOURCE", item_code="RAW", qty=3, uom="Nos")],
			operations=[],
			scrap_items=[],
		)
		self.frappe = types.SimpleNamespace(
			get_doc=Mock(side_effect=lambda dt, name: self.project if dt == "Project" else self.source),
			has_permission=Mock(),
			new_doc=Mock(side_effect=lambda dt: Doc(doctype=dt)),
			copy_doc=Mock(side_effect=lambda doc: Doc(**doc)),
			throw=Mock(side_effect=ValueError),
		)
		spec = importlib.util.spec_from_file_location(
			"bom_creation_test", Path(__file__).resolve().parents[1] / "erpnext_ui/bom_creation.py"
		)
		self.module = importlib.util.module_from_spec(spec)
		with patch.dict(sys.modules, {"frappe": self.frappe}):
			spec.loader.exec_module(self.module)

	def test_existing_copy_is_unsaved_and_not_default(self):
		result = self.module.prepare_copy("PROJECT", "SOURCE")
		self.assertEqual((result["docstatus"], result["project"], result["is_default"]), (0, "PROJECT", 0))
		self.assertEqual(self.source.docstatus, 1)
		self.assertNotIn("project", self.source)
		self.frappe.has_permission.assert_called_with("BOM", "create", throw=True)

	def test_project_bom_currency_uses_permitted_project_company(self):
		self.frappe.get_cached_value = Mock(return_value="INR")
		self.assertEqual(self.module.project_company_currency("PROJECT", "ACME"), "INR")
		self.frappe.get_cached_value.assert_called_once_with("Company", "ACME", "default_currency")
		with self.assertRaises(ValueError):
			self.module.project_company_currency("PROJECT", "OTHER")
		self.frappe.get_cached_value.return_value = None
		with self.assertRaises(ValueError):
			self.module.project_company_currency("PROJECT", "ACME")

	def test_buying_price_list_default_requires_permission_and_active_buying_list(self):
		self.frappe.db = types.SimpleNamespace(get_single_value=Mock(return_value="BUYING"))
		price_list = Doc(enabled=1, buying=1)
		self.frappe.get_doc.return_value = price_list
		self.frappe.get_doc.side_effect = None
		self.assertEqual(self.module.default_buying_price_list(), "BUYING")
		self.frappe.has_permission.assert_called_with("BOM", "create", throw=True)
		price_list.buying = 0
		self.assertEqual(self.module.default_buying_price_list(), "")
		price_list.buying = 1
		price_list.denied = True
		with self.assertRaises(PermissionError):
			self.module.default_buying_price_list()

	def test_template_rows_do_not_keep_source_identities(self):
		self.source.uom = "Box"
		self.source.currency = "USD"
		self.source.conversion_rate = 83
		result = self.module.prepare_copy("PROJECT", "TEMPLATE", "UI BOM Template")
		self.assertEqual(result["items"][0]["item_code"], "RAW")
		self.assertNotIn("parent", result["items"][0])
		self.assertNotIn("name", result["items"][0])
		self.assertEqual(result["quantity"], 2)
		for field in ("item", "uom", "currency", "conversion_rate"):
			self.assertNotIn(field, result)
		self.assertEqual(self.source["items"][0]["name"], "OLD-ROW")

	def test_disabled_template_rejected(self):
		self.source.enabled = 0
		with self.assertRaises(ValueError):
			self.module.prepare_copy("PROJECT", "TEMPLATE", "UI BOM Template")

	def test_cross_company_and_cancelled_sources_rejected(self):
		for field, value in [("company", "OTHER"), ("docstatus", 2)]:
			with self.subTest(field=field):
				original = self.source[field]
				self.source[field] = value
				with self.assertRaises(ValueError):
					self.module.prepare_copy("PROJECT", "SOURCE")
				self.source[field] = original

	def test_source_and_project_access_required(self):
		for doc in [self.source, self.project]:
			with self.subTest(doc=doc):
				doc.denied = True
				with self.assertRaises(PermissionError):
					self.module.prepare_copy("PROJECT", "SOURCE")
				doc.denied = False

	def test_arbitrary_source_doctype_rejected(self):
		with self.assertRaises(ValueError):
			self.module.prepare_copy("PROJECT", "SECRET", "User")
		self.frappe.get_doc.assert_not_called()

	def test_routing_operations_loaded_with_permission(self):
		self.source.with_operations = 1
		self.source.routing = "ROUTING"
		routing = Doc(operations=[Doc(operation="Cut", time_in_mins=10, name="OLD")])
		self.frappe.get_doc.side_effect = lambda dt, name: (
			self.project if dt == "Project" else routing if dt == "Routing" else self.source
		)
		result = self.module.prepare_copy("PROJECT", "TEMPLATE", "UI BOM Template")
		self.assertEqual(result["operations"][0]["operation"], "Cut")
		self.assertEqual(result["with_operations"], 1)
		routing.denied = True
		with self.assertRaises(PermissionError):
			self.module.prepare_copy("PROJECT", "TEMPLATE", "UI BOM Template")

	def test_disabled_operations_are_not_reenabled_when_using_template(self):
		self.source.with_operations = 0
		self.source.routing = "ROUTING"
		self.source.operations = [Doc(operation="Cut", time_in_mins=10)]
		result = self.module.prepare_copy("PROJECT", "TEMPLATE", "UI BOM Template")
		self.assertEqual(result["with_operations"], 0)
		self.assertIsNone(result["routing"])
		self.assertFalse(result.get("operations"))

	def test_project_sales_items_filter_orders_and_preserve_units(self):
		order = Doc(name="SO-1", items=[Doc(name="ROW-1", item_code="FG", qty=12, uom="Box", conversion_factor=5, stock_qty=60, delivery_date="2026-12-05")])
		item = Doc(name="FG", item_name="Product", stock_uom="Nos", is_stock_item=1)
		item.has_permission = Mock(return_value=True)
		self.frappe.get_list = Mock(return_value=[Doc(name="SO-1")])
		self.frappe.get_doc.side_effect = lambda dt, name: (
			self.project if dt == "Project" else order if dt == "Sales Order" else item
		)
		result = self.module.project_sales_order_items("PROJECT")
		self.assertEqual(result[0]["sales_order"], "SO-1")
		self.assertEqual(result[0]["delivery_date"], "2026-12-05")
		self.assertEqual((result[0]["stock_uom"], result[0]["uom"]), ("Nos", "Box"))
		self.assertEqual(result[0]["stock_qty"], 60)
		filters = self.frappe.get_list.call_args.kwargs["filters"]
		self.assertEqual(filters["project"], "PROJECT")
		self.assertEqual(filters["company"], "ACME")
		self.assertEqual(filters["docstatus"], 1)
		item.has_permission.return_value = False
		self.assertEqual(self.module.project_sales_order_items("PROJECT"), [])
		order.denied = True
		with self.assertRaises(PermissionError):
			self.module.project_sales_order_items("PROJECT")

	def test_sales_items_mark_project_draft_and_submitted_boms(self):
		order = Doc(name="SO-1", items=[
			Doc(name="ROW-1", item_code="FG-1", qty=1, uom="Nos"),
			Doc(name="ROW-2", item_code="FG-2", qty=1, uom="Nos"),
		])
		items = {name: Doc(name=name, item_name=name, stock_uom="Nos", is_stock_item=1) for name in ("FG-1", "FG-2")}
		for item in items.values():
			item.has_permission = Mock(return_value=True)
		self.frappe.get_list = Mock(side_effect=lambda dt, **kwargs: ["FG-1"] if dt == "BOM" else [Doc(name="SO-1")])
		self.frappe.get_doc.side_effect = lambda dt, name: self.project if dt == "Project" else order if dt == "Sales Order" else items[name]
		rows = self.module.project_sales_order_items("PROJECT", include_bom_status=True)
		self.assertEqual([(row["item_code"], row["has_existing_bom"]) for row in rows], [("FG-1", True), ("FG-2", False)])
		bom_query = self.frappe.get_list.call_args_list[0]
		self.assertEqual(bom_query.args[0], "BOM")
		self.assertEqual(bom_query.kwargs["filters"], {"project": "PROJECT", "company": "ACME", "docstatus": ["in", [0, 1]]})
		self.assertEqual(bom_query.kwargs["pluck"], "item")
