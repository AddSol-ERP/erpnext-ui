import { useProjectNames } from "@/pages/Production/useProjectNames";
import { useTranslation } from "react-i18next";
import LinkField from "../LinkField";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormField } from "../FormField";
import { cn } from "cn";

const ALL = "__all__";

/**
 * Shared filter field body (select / date / link).
 * Parent owns values; this component reports the full next values object.
 */
export default function FilterFields({
  config,
  values = {},
  onValuesChange,
  className,
  // Inline lays the fields out as a wrapping row beside the search box, for a
  // toolbar with room. Without it the fields stack, which is right inside the
  // dropdown/Sheet and wrong in a toolbar.
  inline = false,
}) {
  const { t } = useTranslation();

  const update = (field, value) => {
    const next = { ...values };
    if (value === ALL || value == null || value === "") {
      delete next[field];
    } else {
      next[field] = value;
    }
    onValuesChange(next);
  };

  const filters = config?.filters || [];
  const projectNames = useProjectNames(filters.some((f) => f.showProjectName) ? [values.project] : []);

  if (!filters.length) {
    return (
      <p className="text-sm text-muted-foreground">{t("common.noData")}</p>
    );
  }

  return (
    <div
      className={cn(
        // items-start, not items-end: the controls are the same height but a
        // field with a hint is not, and bottom-aligning a row of mixed heights
        // makes the labels sit at different levels.
        inline ? "flex flex-wrap items-start gap-2" : "grid grid-cols-1 gap-3",
        className,
      )}
    >
      {filters.map((f) => (
        <div key={f.field}>
          <FormField label={f.label}>
            {f.type === "select" && (
              <Select
                value={values?.[f.field] || ALL}
                onValueChange={(val) => update(f.field, val)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t("common.all")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t("common.all")}</SelectItem>
                  {(f.options || []).map((o) => {
                    const value = typeof o === "object" ? o.value : o;
                    const label = typeof o === "object" ? o.label : o;
                    return (
                      <SelectItem key={String(value)} value={String(value)}>
                        {label}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            )}

            {f.type === "date" && (
              <Input
                type="date"
                value={values?.[f.field] || ""}
                onChange={(e) => update(f.field, e.target.value)}
              />
            )}

            {f.type === "link" && (
              <LinkField
                doctype={f.doctype} displayName={f.showProjectName ? projectNames[values.project] : undefined}
                value={values?.[f.field] || ""}
                onChange={(val) => update(f.field, val)}
                placeholder={`${t("common.selectOption", { field: f.label })}`}
              />
            )}
          </FormField>
        </div>
      ))}
    </div>
  );
}
