"""Display-only PO fallbacks, using the same ordered inputs as the receipt and queue."""

import runpy
import unittest
from unittest.mock import Mock, patch


class Row(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__


class ReceiptProjects(unittest.TestCase):
	def setUp(self):
		self.frappe = Mock()
		self.frappe.whitelist.return_value = lambda fn: fn
		self.frappe.parse_json.side_effect = lambda lines: lines
		self.frappe.has_permission.return_value = True
		with patch.dict("sys.modules", {"frappe": self.frappe, "frappe.utils": Mock()}):
			self.lookup = runpy.run_path("erpnext_ui/visibility.py")["receipt_projects"]

		def records(dt, filters, **kwargs):
			names = filters["name"][1]
			if dt == "Project":
				return [Row(name=n, project_name="Title " + n) for n in names if n != "private"]
			return [Row(name=n, project={"A": "X", "B": "Y"}.get(n)) for n in names if n != "denied"]

		self.frappe.get_list.side_effect = records
		self.frappe.get_all.return_value = []

	def test_order_and_permissions(self):
		lines = [{"purchase_order": n} for n in ("B", "A", "B", "none", "denied")]
		lines.extend([{"project": "private"}, {"project": "Z", "purchase_order": "A"}])
		self.assertEqual(self.lookup(lines), ["Title Y", "Title X", "Title Y", None, None, None, "Title Z"])
		self.assertEqual(self.frappe.get_all.call_args.kwargs["filters"]["parent"], ["in", ["none"]])
		self.assertNotIn("project", lines[0])

	def test_added_line_requires_unambiguous_siblings(self):
		self.frappe.get_all.return_value = [Row(parent="C", project="X"), Row(parent="C", project=None)]
		self.assertEqual(self.lookup([{"purchase_order": "C"}]), ["Title X"])
		self.frappe.get_all.return_value.append(Row(parent="C", project="Y"))
		self.assertEqual(self.lookup([{"purchase_order": "C"}]), [None])
