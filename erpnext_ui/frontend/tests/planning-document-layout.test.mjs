import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildLayoutTree } from "../src/components/GenericForm/buildLayout.js";
import { routedSchedule, routingSelection, assignmentWarnings, sidebarPath, scheduleAssignmentWithoutOperation, scheduleLinkFilters, scheduleRowFilters } from "../src/pages/Projects/operationPlanningContext.js";
import { planningDocumentSections, predesignPreview } from "../src/pages/Projects/planningDocumentLayout.js";

const sectionsFor = (doctype, schedule = false) => {
  const schema = JSON.parse(readFileSync(new URL(
    `../../addsol_sales_costing/doctype/${doctype}/${doctype}.json`,
    import.meta.url,
  )));
  return planningDocumentSections(buildLayoutTree(schema.fields), schedule, (key) => key);
};

test("schedule shows context, related documents and schedule together with two separate resource dialogs", () => {
  const { main, resources } = sectionsFor("operation_schedule_plan", true);
  assert.deepEqual(main.filter((section) => section.fields.length).map((section) => section.fieldname),
    ["planning_context", "schedule_section"]);
  assert.deepEqual(resources.map((section) => section.fields.find((field) => field.fieldtype === "Table").fieldname),
    ["plan_resource_assignments", "resource_assignments"]);
  assert.deepEqual(main[0].fields.map((field) => field.fieldname),
    ["project", "sales_order", "customer", "sales_order_item", "naming_series"]);
  assert.equal(main[0].fields.find((field) => field.fieldname === "sales_order_item")?.label, "Production Item");
  assert.equal(main.flatMap((section) => section.fields).filter((field) => field.fieldname === "routing").length, 0);
});

test("PreDesign shows supported controls and previews the existing material-only calculation", () => {
  const { main, resources } = sectionsFor("predesign_cost");
  assert.deepEqual(main.map((section) => section.fieldname), ["header", "details", "section_totals"]);
  assert.equal(main[1].label, "sales.costAndSchedule.formTabs.costHeadList");
  assert.deepEqual(main[1].fields.map((field) => field.fieldname), ["items"]);
  assert.deepEqual(main[2].fields.map((field) => field.fieldname),
    ["total_cost", "transport_amount", "selling_price", "margin_amount", "margin_percent"]);
  assert.deepEqual(resources, []);
  assert.deepEqual(predesignPreview({ items: [{ qty: 3, base_price: 10.125 }], transport_amount: 8, selling_price: 40 }), {
    total_cost: "30.38", margin_amount: "9.62", margin_percent: "24.05",
  });
});

test("changing or removing a head with an assignment is blocked", () => {
  const assignments = [{ operation_head: "Assembly" }];
  assert.equal(scheduleAssignmentWithoutOperation([{ operation_head: "Assembly" }], assignments), undefined);
  assert.equal(scheduleAssignmentWithoutOperation([{ operation_head: "Testing" }], assignments), "Assembly");
  assert.equal(scheduleAssignmentWithoutOperation([], assignments), "Assembly");
});

test("work order and operation assignment pickers follow the current document", () => {
  for (const project of ["PROJ-1", "PROJ-2"]) {
    assert.deepEqual(scheduleLinkFilters("work_order", {
      project, company: "Example Company", sales_order: "SO-1",
    }), { project, company: "Example Company", sales_order: "SO-1" });
  }
  const doc = { schedule_items: [{ operation_head: "Assembly" }, { operation_head: "" }] };
  assert.deepEqual(scheduleRowFilters("operation_head", "resource_assignments", doc), {
    name: ["in", ["Assembly"]],
  });
  assert.equal(scheduleRowFilters("operation_head", "plan_resource_assignments", doc), undefined);
});

test("project estimate navigation survives reload without affecting standalone Sales", () => {
  for (const pathname of ["/sales/PreDesign Cost", "/sales/PreDesign%20Cost/new", "/sales/PreDesign%20Cost/PDC-1"]) {
    assert.equal(sidebarPath({ pathname, search: "?project=P%26A" }), "/projects");
    assert.equal(sidebarPath({ pathname, search: "" }), pathname);
  }
  const pathname = "/sales/PreDesign%20Cost%20Settings";
  assert.equal(sidebarPath({ pathname, search: "?project=P" }), pathname);
});

test("assignment review names only applicable empty or incomplete tables", () => {
  const plan = "operationPlanning.planResources";
  const operation = "operationPlanning.operationResources";
  const head = { operation_head: "Assembly" };
  const doc = { schedule_items: [head] };
  const employee = { resource_type: "Planner", resource_source: "Employee", employee: "E1" };
  assert.deepEqual(assignmentWarnings({}), [plan]);
  assert.deepEqual(assignmentWarnings(doc), [plan, operation]);
  doc.plan_resource_assignments = [employee];
  assert.deepEqual(assignmentWarnings(doc), [operation]);
  doc.resource_assignments = [{ ...head, resource_type: "Machine", resource_source: "Workstation", workstation: "W1" }];
  assert.deepEqual(assignmentWarnings(doc), []);
  doc.plan_resource_assignments.push({ ...employee, employee: "" });
  assert.deepEqual(assignmentWarnings(doc), [plan]);
  doc.plan_resource_assignments = [{ resource_source: "Outsourced Team", resource_type: "Team", outsourced_team: "T1" }];
  doc.resource_assignments.push(employee);
  assert.deepEqual(assignmentWarnings(doc), [operation]);
  doc.resource_assignments = [{ ...head, ...employee, workstation: "W1" }];
  assert.deepEqual(assignmentWarnings(doc), [operation]);
});

test("Review Add targets the matching resource section for each warning", () => {
  const { resources } = sectionsFor("operation_schedule_plan", true);
  const warnings = assignmentWarnings({ schedule_items: [{ operation_head: "Assembly" }] });
  assert.deepEqual(warnings.map((key) => resources.find((section) => section.labelKey === key)?.fieldname),
    ["plan_resources_section", "resources_section"]);
});

test("routing preserves first head order, overrides, dates and only matching resources", () => {
  const { main } = sectionsFor("operation_schedule_plan", true);
  assert.equal(main.flatMap((section) => section.fields).some((field) => field.fieldname === "quotation"), false);
  const row = { operation_head: "A", start_date: "2026-12-01", end_date: "2026-12-02", name: "old" };
  const keep = { operation_head: "A", employee: "E" };
  const doc = { schedule_items: [row, { operation_head: "B" }], resource_assignments: [keep, { operation_head: "B" }] };
  assert.deepEqual(routedSchedule(doc, [
    { operation: "one", custom_operation_head: "C" }, { operation: "two" }, { operation: "one" }, { operation: "missing" },
  ], new Map([["one", "A"], ["two", "A"]])), {
    missing: ["missing"], conflictingRules: [], schedule_items: [{ operation_head: "C", idx: 1, approval_template: "" }, { ...row, idx: 2, approval_template: "" }], resource_assignments: [keep],
  });
  assert.equal(doc.resource_assignments.length, 2);
});

test("selecting an unmapped or empty routing preserves manual operations and assignments", () => {
  const doc = { schedule_items: [{ operation_head: "Manual" }], resource_assignments: [{ operation_head: "Manual", employee: "E1" }] };
  for (const operations of [[], [{ operation: "No mapped head" }]]) {
    const result = routingSelection(doc, operations, new Map());
    assert.equal(result.hasMappedOperations, false);
    assert.deepEqual(result.schedule_items, doc.schedule_items);
    assert.deepEqual(result.resource_assignments, doc.resource_assignments);
  }
});

test("schedule rows expose individual approval rules and routing defaults", () => {
  const schema = JSON.parse(readFileSync(new URL("../../addsol_sales_costing/doctype/operation_schedule_plan_item/operation_schedule_plan_item.json", import.meta.url)));
  const field = schema.fields.find((entry) => entry.fieldname === "before_start_template");
  assert.equal(schema.fields.some((entry) => entry.fieldname === "chp"), false);
  assert.equal(field.fieldtype, "Link");
  assert.equal(field.label, "Before Start Hold Point");
  assert.equal(field.options, "UI Operation Approval Template");
  assert.equal(field.in_list_view, 1);
  assert.deepEqual(scheduleRowFilters("before_start_template", "schedule_items", {}), { enabled: 1, approval_point: "Before Start" });
  assert.deepEqual(scheduleRowFilters("after_work_template", "schedule_items", {}), { enabled: 1, approval_point: "After Work" });
  assert.equal(schema.fields.find((entry) => entry.fieldname === "after_work_template").options, "UI Operation Approval Template");
  const result = routedSchedule({}, [
    { operation: "Cut", custom_operation_head: "Cutting", custom_approval_template: "Before start" },
    { operation: "Inspect", custom_operation_head: "Inspection", custom_approval_template: "Customer hold" },
  ], new Map());
  assert.deepEqual(result.schedule_items.map(({ operation_head, approval_template }) => [operation_head, approval_template]),
    [["Cutting", "Before start"], ["Inspection", "Customer hold"]]);
  const both = routedSchedule({}, [{ operation: "Cut", custom_operation_head: "Cutting", custom_before_start_template: "Start rule", custom_after_work_template: "End rule" }], new Map());
  assert.equal(both.schedule_items[0].before_start_template, "Start rule");
  assert.equal(both.schedule_items[0].after_work_template, "End rule");
});
