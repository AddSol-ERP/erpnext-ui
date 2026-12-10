import { useRef } from "react";
import { Button } from "@/components/ui/button";

// Shared picker used by attachment panels and child-table attachments.
export default function FilePicker({ label, onSelect, disabled, multiple, accept }) {
  const input = useRef(null);
  return <>
    <input ref={input} type="file" className="hidden" aria-label={label} disabled={disabled} multiple={multiple} accept={accept} onChange={(event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = "";
      if (files.length) onSelect(files);
    }} />
    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => input.current?.click()}>{label}</Button>
  </>;
}
