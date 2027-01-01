import ast
import types
import unittest
from pathlib import Path
from unittest.mock import Mock


class Row(dict):
    __getattr__ = dict.get


class ScheduleResourceReferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(__file__).resolve().parents[1] / "erpnext_ui/operation_planning.py"
        function = next(node for node in ast.parse(path.read_text()).body if isinstance(node, ast.FunctionDef) and node.name == "get_sales_line_schedules")
        function.decorator_list = []
        cls.frappe = types.SimpleNamespace(get_doc=Mock(), get_list=Mock(), has_permission=Mock(), throw=Mock(side_effect=ValueError))
        namespace = {"frappe": cls.frappe}
        exec(compile(ast.fix_missing_locations(ast.Module(body=[function], type_ignores=[])), str(path), "exec"), namespace)
        cls.lookup = staticmethod(namespace[function.name])

    def test_resources_preserve_scope_and_require_parent_access(self):
        order = types.SimpleNamespace(name="SO", items=[Row(name="LINE")], check_permission=Mock())
        plan = Row(name="PLAN", project="P", schedule_items=[],
            plan_resource_assignments=[Row(resource_type="Crew", resource_source="Employee", employee="EMP", planned_capacity=2, capacity_unit="Hours")],
            resource_assignments=[Row(operation_head="Cut", resource_type="Machine", resource_source="Workstation", workstation="Saw", planned_capacity=3, capacity_unit="Hours")])
        plan.check_permission = Mock()
        self.frappe.get_doc.side_effect = lambda doctype, _name: order if doctype == "Sales Order" else plan
        self.frappe.get_list.side_effect = lambda dt, **kw: [Row(name="PLAN")] if dt == "Operation Schedule Plan" else [Row(name="EMP", employee_name="Sam")]
        resources = self.lookup("SO", "LINE")[0]["resources"]
        self.assertEqual([(row["scope"], row["operation_head"], row["resource"]) for row in resources], [("plan", None, "EMP"), ("operation", "Cut", "Saw")])
        self.assertEqual(resources[0]["resource_name"], "Sam")
        order.check_permission.assert_called_with("read")
        plan.check_permission.assert_called_with("read")


if __name__ == "__main__":
    unittest.main()
