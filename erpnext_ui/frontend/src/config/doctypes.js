/**
 * Doctype Display Configuration
 *
 * For each doctype, define:
 * - list: which fields to show as title, subtitle, meta, and status
 * - searchFields: fields to search against
 * - baseFilters: default filters applied to list queries
 * - fields: explicit field list to fetch (optional — auto from metadata if omitted)
 *
 * Pattern:
 *   titleField  → displayed as the primary row text (bold)
 *   subtitleField → secondary row text (grey)
 *   metaField   → extra info shown on desktop (date, amount, etc.)
 *   statusField → drives the status badge color
 */
export const DOCTYPE_CONFIG = {
  "UI Operation Approval Template": {
    list: { titleField: "rule_name", subtitleField: "approval_role", metaField: "approval_point", statusField: "enabled" },
    searchFields: ["rule_name"],
  },
  "UI Operation Approval Perspective": {
    list: { titleField: "perspective_name", statusField: "enabled" },
    searchFields: ["perspective_name"],
  },
  "UI Operation Approval Instruction": {
    list: { titleField: "instruction_name", subtitleField: "perspective", metaField: "approval_point", statusField: "enabled" },
    searchFields: ["instruction_name"],
  },
  Operation: {
    list: { titleField: "name", subtitleField: "description" },
    searchFields: ["name"],
  },
  Routing: {
    list: { titleField: "name" },
    searchFields: ["name"],
  },
  "UI BOM Template": {
    list: { titleField: "template_name", subtitleField: "item", metaField: "company", statusField: "enabled" },
    searchFields: ["template_name", "item"],
    form: { layout: "tabs" },
  },
  // ============================
  // HR MODULE
  // ============================
  Employee: {
    list: {
      titleField: "employee_name",
      subtitleField: "designation",
      metaField: "department",
      statusField: "status",
      views: ["list", "kanban"],
      defaultView: "kanban",
      sortFields: ["modified", "creation", "status"],
      cardFields: ["company", "date_of_joining"],
      imageField: "image",
      cardIcon: "user",
      groupByStatus: false,
      cardTitleLines: 2,
    },
    searchFields: ["employee_name", "employee", "designation"],
    // Large master → force multi-step form (overrides auto layout)
    form: { layout: "stepper" },
  },
  Department: {
    list: {
      titleField: "department_name",
      subtitleField: "",
      metaField: "",
      statusField: "disabled",
    },
    searchFields: ["department_name"],
    baseFilters: [],
  },
  Designation: {
    list: {
      titleField: "designation_name",
      subtitleField: "",
      metaField: "",
      statusField: "",
    },
    searchFields: ["designation_name"],
  },
  "Leave Type": {
    list: {
      titleField: "leave_type_name",
      subtitleField: "max_days",
      metaField: "",
      statusField: "is_active",
    },
    searchFields: ["leave_type_name"],
    form: { layout: "single" },
  },
  "Holiday List": {
    list: {
      titleField: "holiday_list_name",
      subtitleField: "",
      metaField: "",
      statusField: "",
    },
    searchFields: ["holiday_list_name"],
  },
  Attendance: {
    list: {
      titleField: "employee_name",
      subtitleField: "employee",
      metaField: "attendance_date",
      statusField: "status",
    },
    searchFields: ["employee_name", "employee"],
    baseFilters: [],
  },
  "Salary Structure": {
    list: {
      titleField: "name",
      subtitleField: "company",
      metaField: "",
      statusField: "is_active",
    },
    searchFields: ["name"],
    nativeForm: true,
  },
  "Overtime Log": {
    list: {
      titleField: "employee_name",
      subtitleField: "employee",
      metaField: "attendance_date",
      statusField: "status",
    },
    searchFields: ["employee_name", "employee"],
    readOnly: true,
  },
  "Salary Slip": {
    list: {
      titleField: "employee_name",
      subtitleField: "employee",
      metaField: "posting_date",
      statusField: "docstatus",
    },
    searchFields: ["employee_name", "employee"],
    readOnly: true,      // renders ERPNext print format instead of editable form
  },
  ToDo: {
    // ToDo is assignment-scoped in Frappe: users can see their assigned rows
    // without having permission to read DocType/Workflow records required by
    // GenericForm. Open the stock form, which uses Frappe's native ToDo access.
    nativeForm: true,
    list: {
      titleField: "description",
      titleFieldIsHtml: true,
      titleMaxLength: 100,
      titleHeaderKey: "common.description",
      subtitleField: "reference_type",
      metaField: "date",
      metaHeaderKey: "common.dueDate",
      statusField: "status",
      additionalColumns: [
        {
          field: "custom_for_information_only",
          headerKey: "dashboard.myTodos.taskType",
          format: "todoKind",
          hideBelow: "md",
        },
        { field: "priority", headerKey: "common.priority", hideBelow: "lg" },
        { field: "assigned_by", headerKey: "common.assignedBy", hideBelow: "lg" },
        { field: "reference_name", headerKey: "common.referenceDocument", hideBelow: "lg" },
      ],
    },
    searchFields: ["description", "reference_name"],
    form: {
      titleField: "description",
      titleFieldIsHtml: true,
      titleMaxLength: 100,
    },
  },
  "Job Opening": {
    list: {
      titleField: "job_title",
      subtitleField: "designation",
      metaField: "publish",
      statusField: "status",
    },
    searchFields: ["job_title", "designation"],
  },
  "Job Applicant": {
    list: {
      titleField: "applicant_name",
      subtitleField: "email_id",
      metaField: "job_title",
      statusField: "status",
    },
    searchFields: ["applicant_name", "email_id"],
  },

  // ============================
  // SALES MODULE
  // ============================
  Customer: {
    list: {
      titleField: "customer_name",
      subtitleField: "customer_type",
      metaField: "territory",
      statusField: "disabled",
    },
    searchFields: ["customer_name", "name"],
  },
  Lead: {
    list: {
      titleField: "lead_name",
      subtitleField: "company_name",
      metaField: "status",
      statusField: "status",
    },
    searchFields: ["lead_name", "company_name", "email_id"],
  },
  Opportunity: {
    list: {
      titleField: "opportunity_from",
      subtitleField: "customer_name",
      metaField: "expected_closing",
      statusField: "status",
    },
    searchFields: ["customer_name", "opportunity_from"],
    nativeForm: true,
  },
  Quotation: {
    list: {
      titleField: "customer_name",
      subtitleField: "name",
      metaField: "transaction_date",
      statusField: "status",
    },
    searchFields: ["customer_name", "name"],
    nativeForm: true,
  },
  "Sales Order": {
    list: {
      titleField: "customer_name",
      subtitleField: "name",
      metaField: "transaction_date",
      statusField: "status",
    },
    searchFields: ["customer_name", "name"],
    nativeForm: true,
  },
  "Sales Invoice": {
    list: {
      titleField: "customer_name",
      subtitleField: "name",
      metaField: "posting_date",
      statusField: "status",
    },
    searchFields: ["customer_name", "name"],
    nativeForm: true,
  },
  Item: {
    list: {
      titleField: "item_name",
      subtitleField: "item_code",
      metaField: "item_group",
      statusField: "disabled",
    },
    searchFields: ["item_name", "item_code"],
  },
  "PreDesign Cost": {
    list: {
      titleField: "customer",
      subtitleField: "name",
      metaField: "cost_date",
      additionalColumns: [
        {
          field: "rating_description",
          headerKey: "sales.costAndSchedule.ratingDescription",
        },
        {
          field: "total_cost",
          headerKey: "sales.costAndSchedule.totalCost",
          format: "currency",
          currencyField: "currency",
        },
      ],
      currencyField: "currency",
      statusField: "status",
    },
    searchFields: ["name", "customer", "project", "sales_order"],
  },
  "Operation Schedule Plan": {
    list: {
      titleField: "project",
      subtitleField: "customer",
      metaField: "company",
      statusField: "docstatus",
      planning: {
        titleField: "name",
        subtitleField: "project",
        metaField: "",
        planningColumns: [["project", "project"]],
      },
    },
    searchFields: ["name", "project", "customer", "sales_order"],
  },
  "Cost Head": {
    list: {
      titleField: "cost_head_name",
      subtitleField: "line_type",
      metaField: "parent_cost_head",
      statusField: "disabled",
    },
    searchFields: ["cost_head_name", "parent_cost_head"],
    // These masters use autoname=field:*. Frappe rewrites the field from the
    // stored name on save, so edits need a rename operation instead.
    readOnlyFields: ["cost_head_name"],
  },
  "Operation Head": {
    list: {
      titleField: "operation_head_name",
      subtitleField: "parent_operation_head",
      metaField: "sort_order",
      statusField: "disabled",
      planning: {
        metaHeaderKey: "operationPlanning.sortOrder",
        planningColumns: [["parent_operation_head", "parentOperationHead"]],
      },
    },
    searchFields: ["operation_head_name", "parent_operation_head"],
    readOnlyFields: ["operation_head_name"],
  },
  "Resource Type": {
    list: {
      titleField: "resource_type_name",
      subtitleField: "resource_source",
      metaField: "assignment_scope",
      statusField: "is_active",
      planning: {
        metaHeaderKey: "operationPlanning.assignmentScope",
        planningColumns: [["resource_source", "resourceSource"]],
      },
    },
    searchFields: ["resource_type_name", "resource_source"],
    readOnlyFields: ["resource_type_name"],
  },
  "Outsourced Team": {
    list: {
      titleField: "team_name",
      subtitleField: "supplier",
      metaField: "capacity_unit",
      statusField: "is_active",
      planning: {
        metaField: "",
        omitModified: true,
        planningColumns: [["supplier", "supplier"]],
      },
    },
    searchFields: ["name", "team_name", "supplier"],
    form: { titleField: "team_name" },
  },

  // ============================
  // PURCHASE MODULE
  // ============================
  Supplier: {
    list: {
      titleField: "supplier_name",
      subtitleField: "supplier_type",
      metaField: "",
      statusField: "disabled",
    },
    searchFields: ["supplier_name", "name"],
  },
  "Purchase Order": {
    list: {
      titleField: "supplier",
      subtitleField: "name",
      metaField: "transaction_date",
      statusField: "status",
    },
    searchFields: ["supplier", "name"],
    nativeForm: true,
  },
  "Purchase Receipt": {
    list: {
      titleField: "supplier",
      subtitleField: "name",
      metaField: "posting_date",
      statusField: "status",
    },
    searchFields: ["supplier", "name"],
    nativeForm: true,
  },
  "Purchase Invoice": {
    list: {
      titleField: "supplier",
      subtitleField: "name",
      metaField: "posting_date",
      statusField: "status",
    },
    searchFields: ["supplier", "name"],
    nativeForm: true,
  },
  "Supplier Quotation": {
    list: {
      titleField: "supplier",
      subtitleField: "name",
      metaField: "transaction_date",
      statusField: "status",
    },
    searchFields: ["supplier", "name"],
    nativeForm: true,
  },
  "Request for Quotation": {
    list: {
      titleField: "name",
      subtitleField: "company",
      metaField: "transaction_date",
      statusField: "status",
    },
    searchFields: ["name"],
    nativeForm: true,
  },

  // ============================
  // STOCK MODULE (enhancements)
  // ============================
  Warehouse: {
    list: {
      titleField: "warehouse_name",
      subtitleField: "company",
      metaField: "",
      statusField: "disabled",
    },
    searchFields: ["warehouse_name"],
  },

  // BOM is a stock master but it is the *bridge* from Project to items: the
  // Store module resolves "which items does this project need" by looking up
  // `BOM.project` and exploding that BOM (erpnext_ui.api.get_project_items).
  //
  // A BOM with no project is invisible to that lookup, so tagging a BOM with a
  // project is a prerequisite for project-scoped indents. It is exposed through
  // GenericForm rather than the desk so whoever owns engineering can do it
  // without leaving the SPA.
  //
  // `project` is deliberately part of searchFields: with ~1 BOM per project on
  // a manufacturing site, "which BOM belongs to project X" is the first question
  // anyone asks, and the list is filtered far more often than it is browsed.
  Project: {
    list: {
      titleField: "project_name",
      subtitleField: "name",
      metaField: "modified",
      statusField: "status",
      views: ["list", "kanban"],
      defaultView: "kanban",
      sortFields: ["modified", "creation", "project_name", "status"],
      defaultSort: { field: "modified", direction: "desc" },
      cardFields: ["customer", "priority", "expected_end_date"],
      groupByStatus: false,
      cardIcon: "folder",
    },
    searchFields: ["name", "project_name"],
    form: { layout: "tabs" },
  },
  "Production Plan": {
    list: { titleField: "name", subtitleField: "project", metaField: "posting_date", statusField: "status" },
    searchFields: ["name", "project"],
    form: { layout: "tabs" },
  },
  "Work Order": {
    list: { titleField: "name", subtitleField: "production_item", metaField: "planned_start_date", statusField: "status" },
    searchFields: ["name", "production_item", "project"],
    form: { layout: "tabs" },
  },
  "Stock Entry": {
    list: { titleField: "name", subtitleField: "stock_entry_type", metaField: "posting_date", statusField: "docstatus" },
    searchFields: ["name", "work_order"],
    form: { layout: "tabs" },
  },
  BOM: {
    list: {
      titleField: "item_name",
      subtitleField: "name",
      metaField: "modified",
      statusField: "docstatus",
    },
    searchFields: ["name", "item_name", "project"],
    baseFilters: [["is_active", "=", 1]],
    form: { layout: "tabs" },
  },

  "Stock Reconciliation": {
    list: {
      titleField: "name",
      subtitleField: "company",
      metaField: "posting_date",
      statusField: "docstatus",
    },
    searchFields: ["name"],
    nativeForm: true,
  },

  // Reached from the Production hub and from the Store print action through the
  // generic `/:hub/print/:doctype/:name` route. The generic route resolves ANY
  // string, so an undeclared doctype never 404s -- it silently degrades to the
  // fallback config and the list shows MR-2026-0001 with no hint of whether the
  // indent was for material, a purchase or a transfer. `material_request_type`
  // is the field that answers that, and `status` carries ERPNext's own
  // "Partially Ordered"/"Received" progression.
  "Material Request": {
    list: {
      titleField: "title",
      subtitleField: "material_request_type",
      metaField: "transaction_date",
      statusField: "status",
    },
    searchFields: ["title", "material_request_type"],
  },

  // `/production/Cutting Plan` (hub tile) and `/production/Cutting Plan/new`
  // (Job Card preview -> "Plan cutting") are both navigate() targets, so this
  // doctype has to be declared for the route audit to pass.
  //
  // The doctype has neither a `status` nor a title field, and it is not
  // submittable, so `statusField` is empty: GenericList renders a blank badge
  // for that, which is honest -- naming `docstatus` here would print "Draft"
  // forever on a document that can never be anything else. `source_serial_no`
  // is the plate being cut, which is what identifies the row.
  "Cutting Plan": {
    list: {
      titleField: "source_serial_no",
      subtitleField: "company",
      metaField: "modified",
      statusField: "",
    },
    searchFields: ["source_serial_no", "company"],
  },

  // NL-only (addsol_nl_custom). A submittable stock document that consumes a
  // source Serial No and, on submit, creates and submits a Repack Stock Entry
  // moving the offcuts back into the same warehouse.
  //
  // No `nativeForm`: this used to hand out to the ERPNext desk, and now has a
  // bespoke SPA list and form at /store/plate-offcut because the offcut rows are
  // priced live from the server as they are typed. DOCTYPE_CONFIG is static, so
  // the tile and nav entry are gated on `hasApp("addsol_nl_custom")` -- without
  // that they would appear on every customer and link to a doctype that is not
  // there.
  "Plate Offcut": {
    list: {
      titleField: "name",
      subtitleField: "source_item",
      metaField: "warehouse",
      statusField: "docstatus",
    },
    searchFields: ["name", "source_item", "heat_number"],
  },

  // ============================
  // QUALITY MODULE (enhancements)
  // ============================
  // The parameter-group master is served by its own screens
  // (`/quality/parameter-groups`), but the generic `/quality/:doctype` routes
  // also resolve it -- and a doctype with no entry here falls back to
  // `titleField: "name"`, which for this doctype is the same string as
  // `group_name` anyway. Declared so the fallback is deliberate rather than
  // accidental.
  "Quality Inspection Parameter Group": {
    list: {
      titleField: "group_name",
      subtitleField: "",
      metaField: "modified",
      statusField: "",
    },
    searchFields: ["group_name", "name"],
  },
  "Non Conformance": {
    list: {
      titleField: "subject",
      subtitleField: "name",
      // The doctype has NO `date` field -- it was named here, and a field the
      // doctype lacks fails the WHOLE query, so this list was dead too.
      // `modified` is a standard field and always exists.
      metaField: "modified",
      statusField: "status",
    },
    searchFields: ["subject", "name"],
  },
  "Quality Action": {
    list: {
      // ERPNext's CAPA doctype. It has no title field -- the name
      // (QA-ACT-00001) IS the label -- and `corrective_preventive` is what
      // says which half of the CAPA a row is.
      //
      // This entry used to be "Corrective Action", which is a FIELD on
      // "Non Conformance" and not a doctype at all: the tile asked ERPNext for
      // `resource/Corrective Action` and was answered "DocType Corrective
      // Action not found".
      titleField: "name",
      subtitleField: "corrective_preventive",
      metaField: "date",
      statusField: "status",
    },
    searchFields: ["name", "goal"],
  },
  "Quality Procedure": {
    list: {
      titleField: "quality_procedure_name",
      subtitleField: "process_owner_full_name",
      metaField: "",
      // `procedure_scope` and `is_active` were named here; NEITHER exists on
      // the doctype, and a field the doctype lacks fails the whole query.
      statusField: "",
    },
    searchFields: ["quality_procedure_name"],
  },
  // ERPNext's stock quality-inspection document, reached from the Quality print
  // action (`/quality/print/Quality Inspection/<name>`). `status` holds the
  // verdict -- the doctype's Select is exactly "Accepted"/"Rejected" -- and
  // `report_date`/`reference_name` come from the doctype's own `search_fields`,
  // so every column named here is one the server already indexes.
  "Quality Inspection": {
    list: {
      titleField: "item_code",
      subtitleField: "quality_inspection_template",
      metaField: "report_date",
      statusField: "status",
    },
    searchFields: ["item_code", "reference_name"],
  },
};

/**
 * Get display config for a doctype.
 * Returns a default config if none is defined.
 *
 * Optional form layout override (GenericForm):
 *   form: { layout: "auto" | "single" | "tabs" | "stepper" }
 */
export function getDoctypeConfig(doctype) {
  return (
    DOCTYPE_CONFIG[doctype] || {
      list: {
        titleField: "name",
        subtitleField: "",
        metaField: "modified",
        statusField: "docstatus",
      },
      searchFields: ["name"],
    }
  );
}
