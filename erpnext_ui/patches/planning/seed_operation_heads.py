"""Seed the unified operation head master.

Only missing head rows are created here. The rework patch transfers existing
legacy mappings first, then ``after_migrate`` fills remaining blank Operation
heads from hints. Budget rates are never seeded.
"""

from erpnext_ui.planning_master_data import ensure_operation_heads


def execute():
	ensure_operation_heads()
