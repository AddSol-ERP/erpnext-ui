import { Button } from "../../../components/ui/button";

// The BOM has its own presentation while the existing document controller keeps
// Frappe metadata, attachments, routing and save/submit behavior intact.
export default function BomForm({ tabs, renderSection, actions = [], embedded = false, t }) {
  const fields = tabs.flatMap((tab) => tab.sections.flatMap((section) => section.fields));
  const groups = [
    ["product", t("bomPlanning.product"), ["item", "company", "project", "quantity", "uom"]],
    ["materials", t("bomPlanning.materials"), ["items"]],
    ["operations", t("bomPlanning.operations"), ["with_operations", "routing", "operations", "custom_approval_rules", "inspection_required", "quality_inspection_required", "quality_inspection_template"]],
  ];
  const primary = new Set(groups.flatMap(([, , names]) => names));
  const extraTabs = tabs.map((tab) => ({
    ...tab,
    sections: tab.sections.map((section) => ({ ...section, fields: section.fields.filter((field) => !primary.has(field.fieldname)) })).filter((section) => section.fields.length),
  })).filter((tab) => tab.sections.length);

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {groups.map(([id, label, names]) => {
        const section = { label, fields: names.flatMap((name) => fields.filter((field) => field.fieldname === name)) };
        return renderSection(section, `bom-main-${id}`, 0, 1, false, true);
      })}
      {extraTabs.flatMap((tab) => tab.sections.map((section, index) => renderSection(section, `bom-extra-${tab.id}-${index}`, 1, 3)))}
    </div>
    {embedded && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-3 py-2">
      {actions.map((action, index) => <Button key={`${action.label}-${index}`} type="button" size="sm" variant={action.kind === "forward" ? "default" : "outline"} disabled={action.disabled} onClick={action.onClick}>{action.label}</Button>)}
    </div>}
  </div>;
}
