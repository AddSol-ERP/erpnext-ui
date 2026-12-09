"""Seed starter Cost Heads on sites that already have the costing DocTypes."""

from erpnext_ui.planning_master_data import ensure_cost_heads


def execute():
	ensure_cost_heads()
