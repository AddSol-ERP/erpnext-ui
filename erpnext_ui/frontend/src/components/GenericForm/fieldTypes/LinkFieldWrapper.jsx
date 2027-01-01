import LinkField from "../../LinkField";

export default function LinkFieldWrapper({
  field,
  nameField,
  value,
  onChange,
  error,
  filters,
  disabled = false,
}) {
  const isDisabled = disabled || field.read_only;
  return (
    <div className="flex flex-col gap-1" aria-invalid={error ? true : undefined}>
      <LinkField
        nameField={nameField}
        doctype={field.options}
        filters={filters}
        id={field.fieldname}
        value={value || ""}
        onChange={(val) => onChange(val)}
        placeholder={`Search ${field.options || field.label}...`}
        disabled={isDisabled}
      />
    </div>
  );
}
