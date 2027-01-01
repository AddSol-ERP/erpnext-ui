import LinkField from "../LinkField";
import FormSelect from "../FormSelect";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { toast } from "sonner";
import { uploadFile } from "../../services/api";
import { useTranslation } from "react-i18next";
import FilePicker from "../Attachments/FilePicker";
import TextEditorField from "../GenericForm/fieldTypes/TextEditorField";

function FieldRenderer({ nameField, displayName, type, value, options, onChange, id, label, disabled = false, filters, attachmentDoctype, attachmentDocname, attachmentField, attachmentLabel, attachmentCamera = false }) {
  const [uploading, setUploading] = useState(false);
  const { t } = useTranslation();
  switch (type) {
    case "richtext":
      return <TextEditorField field={{ fieldname: id, label }} value={value} onChange={onChange} disabled={disabled} />;
    case "date":
      return <Input id={id} type="date" value={value || ""} disabled={disabled} onChange={(event) => onChange(event.target.value)} />;
    case "datetime":
      return <Input id={id} type="datetime-local" step="1" value={value ? String(value).replace(" ", "T") : ""} disabled={disabled} onChange={(event) => onChange(event.target.value.replace("T", " "))} />;
    case "attach": {
      const selectFile = async ([file]) => {
        if (!file) return;
        setUploading(true);
        try {
          const body = new FormData();
          body.append("file", file);
          body.append("is_private", "1");
          if (attachmentDoctype && attachmentDocname) {
            body.append("doctype", attachmentDoctype);
            body.append("docname", attachmentDocname);
            body.append("fieldname", attachmentField);
          }
          const response = await uploadFile("method/upload_file", body);
          if (!response.message?.file_url) throw new Error(t("common.error"));
          onChange(response.message.file_url);
        } catch (error) {
          toast.error(error.message);
        } finally {
          setUploading(false);
        }
      };
      return <div className="space-y-2">
        {/^\/(?:private\/)?files\//.test(value || "") && <a href={value} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-primary underline">{value.split("/").pop()}</a>}
        {!disabled && <div className="flex flex-wrap gap-2"><FilePicker disabled={uploading} label={uploading ? t("common.uploading") : attachmentLabel || t("attachments.addFiles")} onSelect={selectFile} />{attachmentCamera && <FilePicker camera disabled={uploading} label={t("attachments.camera")} accept="image/*" capture="environment" onSelect={selectFile} />}</div>}
        {!disabled && value && <button type="button" className="text-xs text-destructive underline" onClick={() => onChange("")}>{t("common.remove", { defaultValue: "Remove" })}</button>}
      </div>;
    }
    case "number":
      return (
        <Input
          id={id}
          type="number"
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
      );

    case "select": {
      const opts = typeof options === "string" ? options.split("\n") : [];
      return (
        <FormSelect
          id={id}
          value={value ?? ""}
          onChange={onChange}
          placeholder="—"
          options={opts.map((o) => ({ value: o, label: o }))}
          disabled={disabled}
        />
      );
    }

    case "checkbox":
      return (
        <div className="flex items-center">
          <input
            type="checkbox"
            id={id}
            className="size-4 shrink-0 accent-[var(--brand-primary)]"
            checked={Number(value) === 1}
            onChange={(e) => onChange(e.target.checked ? 1 : 0)}
            disabled={disabled}
          />
        </div>
      );

    case "link":
      return (
        <LinkField nameField={nameField} displayName={displayName}
          id={id}
          doctype={options}
          filters={filters}
          value={value}
          onChange={onChange}
          placeholder="…"
          disabled={disabled}
        />
      );

    default:
      return (
        <Input
          id={id}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
      );
  }
}

export default FieldRenderer;
