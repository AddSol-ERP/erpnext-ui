import { useTranslation } from "react-i18next";
import { FormField } from "../../../components/FormField";
import LinkField from "../../../components/LinkField";

export default function PlanningWarehouseFields({ company, warehouses, onChange, disabled, requireWip = false }) {
  const { t } = useTranslation();
  const filters = { company, is_group: 0, disabled: 0 };
  return ["source", "wip", "fg"].map((key) => <FormField key={key} label={t(`manufacturing.${key}Warehouse`)} required={key !== "wip" || requireWip}>
    <LinkField doctype="Warehouse" filters={filters} value={warehouses[key]} disabled={disabled} onChange={(value) => onChange(key, value)} />
  </FormField>);
}
