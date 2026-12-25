import { useProjectHeading } from "@/pages/Production/useProjectNames";
import { operationPlanningBreadcrumbs, operationPlanningPath } from "../../pages/Projects/operationPlanningContext";
import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useHeader } from "../../context/HeaderContext";
import { useRole } from "../../context/RoleContext";
import { get, getMethod } from "../../services/api";
import { getDoctypeConfig } from "../../config/doctypes";
import { plainText, shortenText } from "../../lib/displayText";
import { openInDesk } from "../../lib/deskUrl";
import ActionBar from "../ActionBar";
import Pagination from "../Pagination";
import RecordListLayout from "../List/RecordListLayout";
import { ListRow } from "../List/ListRow";
import DataTable from "../List/DataTable";
import { StatusBadge } from "../List/StatusBadge";
import KanbanBoard from "../List/KanbanBoard";
import RecordImage from "../List/RecordImage";
import { statusTone } from "../List/statusTones";
import { formatMoney } from "../../lib/money";
import useListPagination from "../../hooks/useListPagination";
import { listFilterHandlers } from "../../lib/filterChips";
import { getApprovalMeta, getWorkflowMeta } from "../../lib/approvalMeta";
import { Plus, RefreshCcw, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Extract the hub name from the first segment of the current path. */
function useHub() {
  const location = useLocation();
  const segments = location.pathname.split("/").filter(Boolean);
  return segments[0] || "";
}

const BASE_FIELDS = ["name", "owner", "creation", "modified", "docstatus"];
const LIST_PREFERENCE_KEY = "erpnext-ui:generic-list-preferences:v1";
const STANDARD_SORT_FIELDS = { name: "Name", creation: "Created", modified: "Modified" };

function readListPreferences(preferenceScope, listConfig) {
  const views = listConfig.views || ["list", "kanban"];
  const defaultView = views.includes(listConfig.defaultView) ? listConfig.defaultView : views[0];
  const defaultSort = listConfig.defaultSort || { field: "modified", direction: "desc" };
  try {
    const stored = JSON.parse(localStorage.getItem(LIST_PREFERENCE_KEY) || "{}")[preferenceScope];
    return {
      view: views.includes(stored?.view) ? stored.view : defaultView,
      sortField: stored?.sortField || defaultSort.field || "modified",
      sortDirection: stored?.sortDirection === "asc" ? "asc" : defaultSort.direction === "asc" ? "asc" : "desc",
    };
  } catch {
    return { view: defaultView, sortField: defaultSort.field || "modified", sortDirection: defaultSort.direction === "asc" ? "asc" : "desc" };
  }
}

/**
 * Status color mapping for status badges.
 */
const STATUS_COLORS = {
  Draft: "open",
  "Not Started": "open",
  Open: "open",
  "To Receive and Bill": "pending",
  "To Receive": "pending",
  "To Bill": "pending",
  Pending: "pending",
  "In Process": "pending",
  Applied: "pending",
  "Waiting for Approval": "pending",
  Approved: "complete",
  Completed: "complete",
  Delivered: "complete",
  Present: "complete",
  Submitted: "pending",
  Active: "complete",
  Cancelled: "danger",
  Rejected: "danger",
  Closed: "danger",
  Absent: "danger",
  "On Leave": "info",
  "Half Day": "warning",
};

function resolveStatus(row, statusField) {
  /**
   * Precedence while the document is STILL IN APPROVAL (docstatus 0):
   * `workflow_state` > the configured status column.
   *
   * An approval Workflow advances `workflow_state`, not `status` -- the seeded
   * and admin-authored workflows here carry no `update_field`, so ERPNext's own
   * `status` column sits at "Draft" for the whole approval. A Quotation in
   * "Waiting For Approval" therefore has to be read off `workflow_state`, or
   * the badge lies.
   *
   * Once submitted (docstatus >= 1) the workflow outcome is settled, and the
   * doctype's own status carries the richer meaning the reader wants
   * ("Ordered"/"Partially Ordered" on a Quotation), so it takes over.
   *
   * `workflow_state` is only requested when the doctype's meta has the field
   * (see getFields) -- never on a hunch, since naming an absent field fails
   * the entire query.
   */
  const raw =
    Number(row.docstatus) === 0 && row.workflow_state
      ? row.workflow_state
      : statusField === "docstatus"
        ? { 0: "Draft", 1: "Submitted", 2: "Cancelled" }[row.docstatus] ||
          "Draft"
        : row[statusField];

  if (!statusField && !(Number(row.docstatus) === 0 && row.workflow_state)) {
    return { label: "", color: "" };
  }

  if (typeof raw === "boolean" || raw === 0 || raw === 1) {
    if (raw === true || raw === 1)
      return { label: "Active", color: "complete" };
    return { label: "Disabled", color: "danger" };
  }

  const label = raw || "Unknown";
  // The table is an exact match on a handful of known values and misses
  // admin-authored workflow states ("Waiting For Approval" is not even spelled
  // with the same case as the entry here). `statusTone` is the shared
  // keyword matcher those states are meant to go through.
  const color = STATUS_COLORS[label] || statusTone(label);
  return { label, color };
}

/* ===============================
   GENERIC LIST PAGE
=============================== */
/**
 * @param {string} [props.doctypeOverride] Real ERPNext doctype name, when the
 *   URL segment is a readable slug rather than the doctype itself.
 *
 *   `/ess/salary-slip` reads better in an address bar than `/ess/Salary Slip`,
 *   but the segment no longer matches the doctype, so GenericList -- which
 *   resolves everything from `useParams()` -- would query a doctype literally
 *   called "salary-slip" and get a 404 from Frappe. The route supplies the real
 *   name here. With no override this is unchanged: the param is the doctype.
 */
export default function GenericListPage({ doctypeOverride, planningAccess }) {
  const params = useParams();
  const doctype = doctypeOverride || params.doctype;
  const hub = useHub();
  const navigate = useNavigate();
  const location = useLocation();
  const requestedProject = planningAccess ? params.project : new URLSearchParams(location.search).get("project") || "";
  const projectContext = requestedProject && ["PreDesign Cost", "Operation Schedule Plan"].includes(decodeURIComponent(doctype || ""))
    ? requestedProject
    : "";
  const heading = useProjectHeading(projectContext);
  const { setHeader } = useHeader();
  const { currentUser = "" } = useRole();
  const { t } = useTranslation();
  const config = useMemo(() => {
    const base = getDoctypeConfig(doctype);
    return planningAccess ? { ...base, list: { ...base.list, ...base.list.planning } } : base;
  }, [doctype, planningAccess]);
  const decodedDoctype = planningAccess ? doctype : decodeURIComponent(doctype);

  const [data, setData] = useState([]);
  const [scheduleItems, setScheduleItems] = useState({ key: "", values: {} });
  const [loadedFieldsByDoctype, setLoadedFieldsByDoctype] = useState({});
  const [metaFieldsByDoctype, setMetaFieldsByDoctype] = useState({});
  const [preferencesByDoctype, setPreferencesByDoctype] = useState({});
  const [search, setSearch] = useState("");
  const [selectedFilters, setSelectedFilters] = useState({});
  const effectiveSelectedFilters = useMemo(
    () => !planningAccess && projectContext ? { ...selectedFilters, project: projectContext } : selectedFilters,
    [planningAccess, projectContext, selectedFilters],
  );
  const [filterConfig, setFilterConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedQuotations, setSelectedQuotations] = useState([]);
  const [quotationOrderStatus, setQuotationOrderStatus] = useState(null);
  const [allRecords, setAllRecords] = useState(false);
  const scheduleItemKey = JSON.stringify(decodedDoctype === "Operation Schedule Plan" ? data.filter((row) => row.name).map((row) => [row.name, row.modified || ""]).sort(([a], [b]) => a.localeCompare(b)) : []);
  useEffect(() => {
    const names = JSON.parse(scheduleItemKey).map(([name]) => name);
    if (!names.length) return undefined;
    let active = true;
    const batches = [];
    for (let i = 0; i < names.length; i += 100) batches.push(names.slice(i, i + 100));
    Promise.all(batches.map((batch) => get("method/erpnext_ui.operation_planning.get_schedule_list_production_items", { names: JSON.stringify(batch) })))
      .then((results) => { if (active) setScheduleItems({ key: scheduleItemKey, values: Object.assign({}, ...results.map((result) => result.message || {})), error: false }); })
      .catch(() => { if (active) setScheduleItems({ key: scheduleItemKey, values: {}, error: true }); });
    return () => { active = false; };
  }, [scheduleItemKey]);

  const {
    page,
    setPage,
    totalItems,
    setTotal,
    setPageSize,
    totalPages,
    resetPage,
    limit_start,
    limit_page_length,
  } = useListPagination({ pageSize: 20 });
  const effectivePageSize = allRecords ? Math.max(totalItems, 1) : limit_page_length;
  const effectiveTotalPages = allRecords ? 1 : totalPages;

  const fieldsCache = useRef({});
  const listConfig = config.list || {};
  const availableViews = listConfig.views || ["list", "kanban"];
  const preferenceScope = `${currentUser || "anonymous"}:${decodedDoctype}`;
  const preferences = preferencesByDoctype[preferenceScope] || readListPreferences(preferenceScope, listConfig);
  const currentView = availableViews.includes(preferences.view)
    ? preferences.view
    : availableViews.includes(listConfig.defaultView) ? listConfig.defaultView : availableViews[0];
  const sortFields = useMemo(() => listConfig.sortFields || ["modified", "creation", "name"], [listConfig.sortFields]);
  const realMetaFields = metaFieldsByDoctype[decodedDoctype] || [];
  const sortOptions = sortFields
    .filter((field) => STANDARD_SORT_FIELDS[field] || realMetaFields.some((metaField) => metaField.fieldname === field))
    .map((field) => ({ field, label: realMetaFields.find((metaField) => metaField.fieldname === field)?.label || STANDARD_SORT_FIELDS[field] || field }));
  const defaultSort = listConfig.defaultSort || { field: "modified", direction: "desc" };
  const currentSortField = sortOptions.some((option) => option.field === preferences.sortField)
    ? preferences.sortField
    : sortOptions.some((option) => option.field === defaultSort.field) ? defaultSort.field : sortOptions[0]?.field || "modified";
  const currentSortDirection = preferences.sortDirection === "asc" ? "asc" : "desc";

  const updatePreference = useCallback((patch) => {
      const next = { ...preferences, ...patch };
    try {
      const stored = JSON.parse(localStorage.getItem(LIST_PREFERENCE_KEY) || "{}");
        localStorage.setItem(LIST_PREFERENCE_KEY, JSON.stringify({ ...stored, [preferenceScope]: next }));
    } catch {
      // The current page still honors the selection when browser storage is unavailable.
    }
    setPreferencesByDoctype((current) => ({ ...current, [preferenceScope]: next }));
  }, [preferenceScope, preferences]);
  const listPath = `${planningAccess ? operationPlanningPath(params.project) : `/${hub}`}/${encodeURIComponent(decodedDoctype)}`;
  const contextQuery = !planningAccess && projectContext ? `?project=${encodeURIComponent(projectContext)}` : "";
  const statusField = config.list.statusField;

  /**
   * The doctype's meta, fetched ONCE per doctype and SHARED.
   *
   * Two things need it: the filter chips need the whole field list, and the
   * query needs to know which configured columns actually exist. Sharing one
   * promise means the second use costs no extra request.
   *
   * Keyed by doctype, so a route change to another doctype fetches its own
   * meta rather than reusing the previous one's.
   *
   * A FAILED fetch resolves to null, which means "unknown" -- and unknown
   * must NOT be treated as "this doctype has no fields", or a permission
   * blip would silently strip every configured column.
   */
  const metaCache = useRef({});
  const doctypeMeta = useCallback(() => {
    const cached = metaCache.current[decodedDoctype];
    if (cached) return cached;
    // The SAME meta the approval screens use, and the same cache: it knows to
    // add a Workflow's state column, which `resource/DocType/<dt>` cannot
    // report -- a Workflow creates that column as a Custom Field, and that
    // endpoint serialises only the DocType's own DocFields. Validating
    // `workflow_state` against it therefore always concluded "absent" and the
    // column was never requested, so the badge fell back to `status`. See
    // `lib/approvalMeta.js`.
    const request = planningAccess
      ? Promise.all([
        get("method/frappe.desk.form.load.getdoctype", { doctype: decodedDoctype }),
        getWorkflowMeta(decodedDoctype),
      ]).then(([response, workflow]) => {
        const fields = response.docs?.find((doc) => doc.name === decodedDoctype)?.fields;
        return fields && { fields, workflowField: workflow?.fieldname };
      }).catch(() => null)
      : getApprovalMeta(decodedDoctype);
    const promise = request.then((meta) => {
      // A failed lookup must not be remembered for the life of the page: the
      // Refresh action should be able to succeed after a blip.
      if (!meta) delete metaCache.current[decodedDoctype];
      return meta;
    });
    metaCache.current[decodedDoctype] = promise;
    return promise;
  }, [decodedDoctype, planningAccess]);

  useEffect(() => {
    if (
      hub !== "purchase" ||
      decodedDoctype !== "Supplier Quotation" ||
      !data.length
    )
      return;
    let active = true;
    getMethod("method/erpnext_ui.quotation_comparison.quotation_order_status", {
      names: JSON.stringify(data.map((row) => row.name)),
    })
      .then((status) => {
        if (active) setQuotationOrderStatus(status);
      })
      .catch(() => {
        if (active) setQuotationOrderStatus(null);
      });
    return () => {
      active = false;
    };
  }, [data, hub, decodedDoctype]);

  const filterUi = useMemo(
    () => listFilterHandlers(setSelectedFilters, resetPage),
    [resetPage],
  );

  const buildFilterConfig = (fields) => {
    const PRIORITY_FIELDS = [
      "workflow_state",
      "status",
      "company",
      "department",
      "supplier",
      "customer",
      "employee",
      "employee_name",
      "posting_date",
      "transaction_date",
      "from_date",
      "to_date",
      "item_code",
      "item_group",
    ];

    const allowedTypes = ["Link", "Select", "Date"];
    let filters = [];

    PRIORITY_FIELDS.forEach((key) => {
      const f = fields.find((x) => x.fieldname === key);
      if (!f) return;
      if (filters.length >= 8) return;

      if (f.fieldtype === "Select" && f.options) {
        filters.push({
          label: f.label,
          field: f.fieldname,
          type: "select",
          options: f.options
            .split("\n")
            .map((o) => o.trim())
            .filter(Boolean),
        });
      }
      if (f.fieldtype === "Link") {
        filters.push({
          label: f.label,
          field: f.fieldname,
          type: "link",
          doctype: f.options,
        });
      }
      if (f.fieldtype === "Date") {
        filters.push({ label: f.label, field: f.fieldname, type: "date" });
      }
    });

    for (const f of fields) {
      if (filters.length >= 8) break;
      if (!f.fieldname || filters.find((x) => x.field === f.fieldname))
        continue;
      if (!allowedTypes.includes(f.fieldtype)) continue;
      if (
        ["name", "owner", "creation", "modified", "idx", "docstatus"].includes(
          f.fieldname,
        )
      )
        continue;

      if (f.fieldtype === "Link") {
        filters.push({
          label: f.label,
          field: f.fieldname,
          type: "link",
          doctype: f.options,
        });
      }
      if (f.fieldtype === "Select" && f.options) {
        filters.push({
          label: f.label,
          field: f.fieldname,
          type: "select",
          options: f.options.split("\n"),
        });
      }
      if (f.fieldtype === "Date") {
        filters.push({ label: f.label, field: f.fieldname, type: "date" });
      }
    }

    return { filters };
  };

  const getFields = useCallback(async () => {
    if (fieldsCache.current[decodedDoctype]) {
      return fieldsCache.current[decodedDoctype];
    }

    const customFields = [];
    const cfg = config.list;
    if (cfg.titleField && cfg.titleField !== "name")
      customFields.push(cfg.titleField);
    if (cfg.subtitleField) customFields.push(cfg.subtitleField);
    if (cfg.metaField) customFields.push(cfg.metaField);
    if (cfg.currencyField) customFields.push(cfg.currencyField);
    if (cfg.statusField) customFields.push(cfg.statusField);
    customFields.push(...(cfg.additionalFields || []));
    customFields.push(...(cfg.additionalColumns || []).map((column) => column.field));
    customFields.push(...(cfg.cardFields || []));
    if (cfg.imageField) customFields.push(cfg.imageField);

    // Drop any column the doctype does not have.
    //
    // `GenericList` does NOT meta-validate the configured fields, and a field
    // the doctype lacks fails the WHOLE query -- so one wrong name in
    // config/doctypes.js takes the entire list down, with an error naming a
    // column rather than the config entry that is wrong. Three such entries
    // existed and had killed the "Non Conformance", "Quality Procedure" and
    // "Corrective Action" lists.
    //
    // The doctype's meta is fetched anyway, for the filter chips, so this
    // costs one shared request rather than an extra one.
    const meta = await doctypeMeta();
    const real = meta?.fields?.map((f) => f.fieldname) || null;
    // A Workflow's state column is what `resolveStatus` reads while a document
    // is still in approval, and it is the one field here that is NOT in
    // config/doctypes.js: it exists only where a Workflow does. So it is
    // requested only when this doctype's meta proves it is there -- naming an
    // absent field fails the whole query (same trap the configured columns are
    // filtered against below), and a failed meta fetch resolves to null, which
    // must NOT be read as "the field exists".
    //
    // The meta must come from `lib/approvalMeta.js`, not `resource/DocType/`:
    // that column is a Custom Field, which the REST meta endpoint cannot
    // report, so validating against it made this check a permanent no-op and
    // the column was never requested.
    const workflowField = meta?.workflowField || null;
    if (
      workflowField &&
      real?.includes(workflowField) &&
      !customFields.includes(workflowField)
    ) {
      customFields.push(workflowField);
    }
    const usable = real
      ? customFields.filter((field) => BASE_FIELDS.includes(field) || real.includes(field))
      : customFields;
    if (real) {
      const dropped = customFields.filter((field) => !BASE_FIELDS.includes(field) && !real.includes(field));
      if (dropped.length) {
        console.warn(
          `[GenericList] ${decodedDoctype}: config names fields the doctype does not have -- ${dropped.join(", ")}`,
        );
      }
    }

    const fields = [...new Set([...BASE_FIELDS, ...usable])];
    // Only remember a list that was validated against real meta. Without meta
    // every configured column is sent unvalidated -- and a failed lookup must
    // not be frozen in place, or Refresh could never repair the list after a
    // blip (the workflow column, in particular, would stay missing).
    if (real) fieldsCache.current[decodedDoctype] = fields;
    return fields;
  }, [decodedDoctype, config, doctypeMeta]);

  const buildFilters = useCallback(() => {
    const filters = [];

    // `baseFilters` are always-on constraints declared in config/doctypes.js --
    // the "cancelled records are not documents" kind of rule. They are merged in
    // first and are NOT clearable from the filter bar, because a user who ticks
    // a status chip should never be able to widen a list past a business rule.
    //
    // This field was documented in doctypes.js and set on two entries but never
    // read anywhere, so it silently did nothing. It is read here.
    (config.baseFilters || []).forEach((f) => filters.push(f));
    if (projectContext && !filters.some(([field]) => field === "project")) {
      filters.push(["project", "=", projectContext]);
    }

    Object.entries(effectiveSelectedFilters).forEach(([field, value]) => {
      if (value === "" || value == null) return;
      // A base filter on the same field is the caller's constraint, not a
      // default; letting a chip widen it would defeat the point above.
      if (filters.some(([f]) => f === field)) return;
      filters.push([field, "=", value]);
    });

    return filters;
  }, [effectiveSelectedFilters, config, projectContext]);

  const buildOrFilters = useCallback(
    (realFields) => {
      // An empty search means "show everything"; `LIKE '%%'` is not equivalent
      // because SQL does not match NULL link fields, which hid plans without a
      // Project/Customer from the list.
      if (!search.trim()) return [];

      const fields = config.searchFields || ["name"];
      // Same reasoning as the list's columns: a search field the doctype does
      // not have fails the whole query, so it is dropped rather than fatal.
      const usable = realFields
        ? fields.filter((f) => BASE_FIELDS.includes(f) || realFields.includes(f))
        : fields;
      return usable.map((f) => [f, "like", `%${search}%`]);
    },
    [search, config],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setQuotationOrderStatus(null);
    try {
      const meta = await doctypeMeta();
      const real = meta?.fields?.map((f) => f.fieldname) || null;
      const fields = await getFields();
      setMetaFieldsByDoctype((current) => ({ ...current, [decodedDoctype]: meta?.fields || [] }));
      setLoadedFieldsByDoctype((current) =>
        current[decodedDoctype] === fields
          ? current
          : { ...current, [decodedDoctype]: fields },
      );
      const filters = buildFilters();
      const orFilters = buildOrFilters(real);

      const params = {
        fields: JSON.stringify(fields),
        filters: JSON.stringify(filters),
        // `order_by` is built only from configured, meta-validated fields (or Frappe's
        // standard timestamp/name columns), so persisted browser values never become raw query text.
        order_by: planningAccess && decodedDoctype === "Operation Head" ? "sort_order asc, name asc" : `${(real?.includes(currentSortField) || STANDARD_SORT_FIELDS[currentSortField]) && sortFields.includes(currentSortField) ? currentSortField : "modified"} ${currentSortDirection}`,
        limit_start: allRecords ? 0 : limit_start,
        ...(!allRecords && { limit_page_length }),
      };

      if (orFilters.length) {
        params.or_filters = JSON.stringify(orFilters);
      }

      const countPromise = get("method/frappe.client.get_count", {
        doctype: decodedDoctype,
        filters: JSON.stringify(filters),
        ...(orFilters.length && { or_filters: JSON.stringify(orFilters) }),
      });
      const listPromise = allRecords ? null : get(`resource/${decodedDoctype}`, params);
      const countRes = await countPromise;
      // Frappe applies a default limit when `limit_page_length` is omitted. For
      // All, fetch the count first and send it as an explicit page length.
      const listRes = listPromise
        ? await listPromise
        : await get(`resource/${decodedDoctype}`, {
          ...params,
          limit_page_length: Math.max(Number(countRes.message) || 0, 1),
        });

      setData(listRes.data || []);
      setTotal(countRes.message || 0);
    } catch (e) {
      console.error(`Failed to load ${decodedDoctype}:`, e);
      setError(e);
      setData([]);
    } finally {
      setLoading(false);
    }
  }, [
    decodedDoctype,
    doctypeMeta,
    getFields,
    buildFilters,
    buildOrFilters,
    currentSortField,
    currentSortDirection,
    sortFields,
    limit_start,
    limit_page_length,
    allRecords,
    setTotal,
    planningAccess,
  ]);

  useEffect(() => {
    const hubName = hub ? hub.charAt(0).toUpperCase() + hub.slice(1) : "";
    const actions = [];

    if (config.nativeForm) {
      actions.push({
        label: t("common.new"),
        variant: "btn-primary",
        icon: Plus,
        onClick: () => openInDesk(decodedDoctype, null, true),
      });
    } else if (!config.readOnly && (!planningAccess || planningAccess.create)) {
      actions.push({
        label: planningAccess ? t("operationPlanning.newSchedule") : t("common.new"),
        variant: "btn-primary",
        icon: Plus,
        onClick: () =>
          navigate(`${listPath}/new${contextQuery}`),
      });
    }

    actions.push({
      label: t("common.refresh"),
      variant: "btn-outline-primary",
      icon: RefreshCcw,
      onClick: loadData,
    });

    setHeader({
      title: heading ? `${decodedDoctype} · ${heading}` : decodedDoctype,
      subtitle: heading ? "" : planningAccess ? t("operationPlanning.sharedMaster") : t("common.module", { name: hubName }),
      breadcrumbs: [
        ...(projectContext ? operationPlanningBreadcrumbs(t, projectContext) : [
          { label: t("common.home"), path: "/" },
          { label: hubName, path: `/${hub}` },
        ]),
        { label: decodedDoctype },
      ],
      actions,
    });
    return () => setHeader({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype, hub, page, config.readOnly, config.nativeForm, planningAccess, params.project, listPath, contextQuery, projectContext, heading, loadData, t]);

  useEffect(() => {
    const loadFilters = async () => {
      // The SAME promise the query uses -- one request for both.
      const meta = await doctypeMeta();
      setMetaFieldsByDoctype((current) => ({ ...current, [decodedDoctype]: meta?.fields || [] }));
      const config = buildFilterConfig(meta?.fields || []);
      if (planningAccess) {
        const options = statusField === "docstatus" ? ["draft", "submitted", "cancelled"]
          : statusField === "disabled" ? ["enabled", "disabled"] : ["inactive", "active"];
        config.filters = [
          { label: t("common.status"), field: statusField, type: "select",
            options: options.map((key, index) => ({ value: String(index), label: t(`operationPlanning.${key}`) })) },
          ...config.filters.filter((filter) => !projectContext || filter.field !== "project"),
        ];
      }
      setFilterConfig(config);
    };
    loadFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
  }, [loadData]);

  const handleSearch = useCallback(
    (q) => {
      setSearch(q);
      resetPage();
    },
    [resetPage],
  );

  const handleRowClick = (doc) => {
    if (config.nativeForm) {
      openInDesk(decodedDoctype, doc.name);
    } else if (config.readOnly) {
      navigate(
        `/${hub}/print/${encodeURIComponent(decodedDoctype)}/${encodeURIComponent(doc.name)}`,
      );
    } else {
      navigate(
        `${listPath}/${encodeURIComponent(doc.name)}${contextQuery}`,
      );
    }
  };

  const mapToList = (row) => {
    const cfg = config.list;
    const status = resolveStatus(row, cfg.statusField);
    if (planningAccess && ["disabled", "is_active"].includes(cfg.statusField)) {
      const active = cfg.statusField === "disabled" ? Number(row.disabled) === 0 : Number(row.is_active) === 1;
      status.label = t(`operationPlanning.${cfg.statusField === "disabled" ? (active ? "enabled" : "disabled") : (active ? "active" : "inactive")}`);
      status.color = active ? "complete" : "danger";
    }
    const rawTitle = cfg.titleField ? row[cfg.titleField] || row.name || "—" : row.name;
    const titleText = cfg.titleFieldIsHtml ? plainText(rawTitle) : String(rawTitle);
    const productionItem = scheduleItems.key === scheduleItemKey ? scheduleItems.values[row.name] : null;
    const productionItemText = productionItem ? [productionItem.item_code, productionItem.item_name !== productionItem.item_code ? productionItem.item_name : ""].filter(Boolean).join(" · ") : "";
    const todoSubtitle = decodedDoctype === "ToDo"
      ? [
          t(Number(row.custom_for_information_only) === 1
            ? "dashboard.myTodos.forInformation"
            : "dashboard.myTodos.actionNeeded"),
          row.priority,
          row.date,
          [row.reference_type, row.reference_name].filter(Boolean).join(" · "),
        ].filter(Boolean).join(" · ")
      : null;

    return {
      title: shortenText(titleText, cfg.titleMaxLength),
      titleHeader: cfg.titleHeaderKey ? t(cfg.titleHeaderKey) : t("common.name"),
      subtitle: decodedDoctype === "ToDo"
        ? todoSubtitle
        : `${[cfg.subtitleField ? row[cfg.subtitleField] || "" : "", productionItemText].filter(Boolean).join(" · ")}${hub === "purchase" && decodedDoctype === "Supplier Quotation" && quotationOrderStatus?.[row.name] ? " · Purchase order exists" : ""}`,
      meta: cfg.metaField
        ? cfg.metaFormat === "currency"
          ? formatMoney(row[cfg.metaField], row[cfg.currencyField])
          : row[cfg.metaField] ?? ""
        : planningAccess ? row.modified?.slice(0, 10) : "",
      metaHeader: cfg.metaHeaderKey ? t(cfg.metaHeaderKey) : t("common.modified"),
      statusLabel: status.label,
      statusColor: status.color,
      raw: row,
    };
  };

  const listData = data.map(mapToList);
  const validatedCardFields = (listConfig.cardFields || []).filter((field) => loadedFieldsByDoctype[decodedDoctype]?.includes(field));
  const validatedImageField = loadedFieldsByDoctype[decodedDoctype]?.includes(listConfig.imageField) ? listConfig.imageField : null;
  const fieldLabels = Object.fromEntries(realMetaFields.map((field) => [field.fieldname, field.label]));

  const isQuotationList =
    hub === "purchase" && decodedDoctype === "Supplier Quotation";
  const toggleQuotation = (name) =>
    setSelectedQuotations((current) =>
      current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name],
    );
  const selection = (name) => (
    <input
      type="checkbox"
      aria-label={t("common.selectRow", { name })}
      checked={selectedQuotations.includes(name)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onChange={() => toggleQuotation(name)}
    />
  );

  const subtitleIsColumn = config.list.planningColumns?.some(([field]) => field === config.list.subtitleField);
  const columns = [
    ...(isQuotationList
      ? [
          {
            id: "select",
            header: "Select",
            cell: (row) => selection(row.raw.name),
          },
        ]
      : []),
    {
      id: "id",
      header: `${t("common.id")} / ${config.list.titleHeaderKey ? t(config.list.titleHeaderKey) : t("common.name")}`,
      cell: (row) => (
        <div
          className="min-w-0 leading-tight"
          title={[
            row.raw.name,
            row.title !== row.raw.name ? row.title : "",
            row.subtitle,
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          <span className="block whitespace-nowrap">{row.raw.name}</span>
          {(row.title !== row.raw.name || (row.subtitle && !subtitleIsColumn)) && (
            <span className="block max-w-xs truncate text-xs font-normal text-muted-foreground">
              {[row.title !== row.raw.name ? row.title : "", subtitleIsColumn ? "" : row.subtitle]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </div>
      ),
    },
    ...(planningAccess ? (config.list.planningColumns || []).map(([field, label]) => ({
      id: field,
      header: t(`operationPlanning.${label}`),
      hideBelow: "md",
      cell: (row) => row.raw[field] ?? "—",
    })) : []),
    ...(decodedDoctype === "Operation Schedule Plan" ? [{
      id: "production_item", header: t("manufacturing.productionItem"), hideBelow: "md",
      cell: (row) => {
        const item = scheduleItems.key === scheduleItemKey ? scheduleItems.values[row.raw.name] : null;
        return item ? <span className="text-sm">{item.item_code}{item.item_name && item.item_name !== item.item_code && <span className="block text-xs text-muted-foreground">{item.item_name}</span>}</span> : "—";
      },
    }] : []),
    ...(!config.list.omitModified ? [{
      id: "meta",
      header: listData[0]?.metaHeader || (config.list.metaHeaderKey ? t(config.list.metaHeaderKey) : t("common.modified")),
      hideBelow: "lg",
      cell: (row) => (
        <span className="text-xs text-muted-foreground">{row.meta}</span>
      ),
    }] : []),
    ...(config.list.additionalColumns || [])
      .filter((column) => {
        const validatedFields = loadedFieldsByDoctype[decodedDoctype];
        return !validatedFields || validatedFields.includes(column.field);
      })
      .map((column) => ({
        id: column.field,
        header: t(column.headerKey),
        hideBelow: column.hideBelow,
        cell: (row) => column.format === "todoKind" ? (
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            {t(Number(row.raw[column.field]) === 1
              ? "dashboard.myTodos.forInformation"
              : "dashboard.myTodos.actionNeeded")}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">
            {column.format === "currency"
              ? formatMoney(row.raw[column.field], row.raw[column.currencyField || config.list.currencyField])
              : row.raw[column.field] || "—"}
          </span>
        ),
      })),
    {
      id: "status",
      header: t("common.status"),
      cell: (row) =>
        row.statusLabel ? (
          <StatusBadge tone={row.statusColor}>{row.statusLabel}</StatusBadge>
        ) : null,
    },
  ];

  return (
    <RecordListLayout
      view={currentView} views={availableViews} onViewChange={(view) => updatePreference({ view })}
      sortOptions={sortOptions} sortField={currentSortField} sortDirection={currentSortDirection}
      onSortFieldChange={(sortField) => { updatePreference({ sortField }); resetPage(); }}
      onSortDirectionChange={(sortDirection) => { updatePreference({ sortDirection }); resetPage(); }}
      loading={loading}
      error={error}
      onRetry={loadData}
      topActions={
        <>
          {decodedDoctype === "Operation Schedule Plan" && scheduleItems.key === scheduleItemKey && scheduleItems.error && <p role="alert" className="px-4 py-2 text-sm text-destructive">{t("common.failedToLoad", { name: t("manufacturing.productionItem") })}</p>}
          {isQuotationList && (
            <div className="flex items-center gap-3 px-4 py-2">
              <Button
                type="button"
                disabled={
                  selectedQuotations.length < 2 ||
                  selectedQuotations.length > 20
                }
                onClick={() =>
                  navigate("/purchase/quotation-comparison", {
                    state: { names: selectedQuotations },
                  })
                }
              >
                {t("common.compareSelected", { count: selectedQuotations.length })}
              </Button>
              <span className="text-sm text-muted-foreground">
                {t("common.selectQuotationsHint")}
              </span>
            </div>
          )}
          <div className="w-full">
            <ActionBar
              compact
              onSearch={handleSearch}
              resultCount={totalItems}
              filterConfig={filterConfig}
              selectedFilters={effectiveSelectedFilters}
              {...filterUi}
            />
          </div>
        </>
      }
      grid={
          <KanbanBoard
            items={listData}
            onItemClick={handleRowClick}
            cardFields={validatedCardFields}
            imageField={validatedImageField}
            icon={listConfig.cardIcon}
            titleLines={listConfig.cardTitleLines}
            groupByStatus={listConfig.groupByStatus === true}
            fieldLabels={fieldLabels}
            renderActions={isQuotationList ? (item) => selection(item.raw.name) : null}
          />
      }
      listCards={
          <div className="flex flex-col">
            {listData.map((item, idx) => (
              <ListRow
                key={item.raw?.name || idx}
                item={item}
                index={decodedDoctype === "Employee" ? undefined : (allRecords ? 0 : limit_start) + idx + 1}
                leading={decodedDoctype === "Employee" ? <RecordImage title={item.title} icon={UserRound} sizeClassName="size-7" /> : undefined}
                onClick={handleRowClick}
                actions={isQuotationList ? selection(item.raw.name) : null}
              />
            ))}
          </div>
      }
      table={
        <DataTable
          columns={columns}
          data={listData}
          rowKey={(row) => row.raw?.name}
          onRowClick={(row) => handleRowClick(row.raw)}
          loading={loading}
          rowOffset={allRecords ? 0 : limit_start}
          showIndex={decodedDoctype !== "Employee"}
          leadingCell={decodedDoctype === "Employee" ? (row) => <RecordImage title={row.title} icon={UserRound} sizeClassName="size-7" /> : undefined}
        />
      }
      pagination={
        <Pagination
          currentPage={page}
          totalPages={effectiveTotalPages}
          onPageChange={setPage}
          totalItems={totalItems}
          pageSize={effectivePageSize}
          pageSizeValue={allRecords ? "all" : String(limit_page_length)}
          onPageSizeChange={(value) => {
            if (value === "all") {
              setAllRecords(true);
              resetPage();
            } else {
              setAllRecords(false);
              setPageSize(Number(value));
            }
          }}
          disabled={loading}
        />
      }
      isEmpty={!loading && listData.length === 0}
      emptyTitle={t("common.noRecords")}
    />
  );
}
