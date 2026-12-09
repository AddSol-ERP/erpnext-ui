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
		self.assertEqual(fields["planning_mode"]["read_only"], 1)
		self.assertTrue(all(fields[name]["hidden"] for name in ("placeholder_item", "placeholder_uom", "routing")))

	def test_direct_mode_is_rejected_even_through_api(self):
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
		with self.assertRaisesRegex(ValueError, "not yet available"):
			settings.validate()


if __name__ == "__main__":
	unittest.main()
