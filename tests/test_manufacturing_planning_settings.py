"""Verify the settings schema and the unavailable direct-planning guard."""

import importlib.util
import json
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1] / "erpnext_ui/addsol_erpnext_ui/doctype/ui_manufacturing_planning_settings"


class ManufacturingPlanningSettingsTest(unittest.TestCase):
	def test_settings_are_unique_per_company_and_default_to_bom(self):
		meta = json.loads((ROOT / "ui_manufacturing_planning_settings.json").read_text())
		fields = {field["fieldname"]: field for field in meta["fields"]}
		self.assertEqual(meta["autoname"], "field:company")
		self.assertEqual(fields["company"]["unique"], 1)
		self.assertEqual(fields["planning_mode"]["default"], "BOM-based")
		self.assertFalse(fields["planning_mode"].get("read_only"))
		self.assertTrue(all(fields[name].get("depends_on") for name in ("placeholder_item", "placeholder_uom", "routing")))

	def test_direct_mode_validates_placeholder(self):
		frappe = types.ModuleType("frappe")
		frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
		document = types.ModuleType("frappe.model.document")
		document.Document = type("Document", (), {})
		spec = importlib.util.spec_from_file_location("planning_settings_tested", ROOT / "ui_manufacturing_planning_settings.py")
		module = importlib.util.module_from_spec(spec)
		with patch.dict(sys.modules, {"frappe": frappe, "frappe.model.document": document}):
			spec.loader.exec_module(module)
		settings = module.UIManufacturingPlanningSettings()
		settings.planning_mode = "BOM-based"
		settings.validate()
		settings.planning_mode = "Direct planning"
		settings.placeholder_item = None
		settings.placeholder_uom = None
		with self.assertRaisesRegex(ValueError, "placeholder item"):
			settings.validate()
		settings.placeholder_item = "SERVICE"
		settings.placeholder_uom = "Nos"
		item = types.SimpleNamespace(disabled=0, is_stock_item=0, has_variants=0, stock_uom="Nos", check_permission=lambda _: None)
		frappe.get_doc = lambda *_: item
		settings.validate()
		item.is_stock_item = 1
		with self.assertRaisesRegex(ValueError, "non-stock"):
			settings.validate()


if __name__ == "__main__":
	unittest.main()
