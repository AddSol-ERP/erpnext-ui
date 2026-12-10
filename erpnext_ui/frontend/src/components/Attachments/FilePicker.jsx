import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Camera } from "lucide-react";

// Shared picker used by attachment panels and child-table attachments.
export default function FilePicker({ label, onSelect, disabled, multiple, accept, capture, camera = false }) {
  const input = useRef(null);
  return <>
    <input ref={input} type="file" className="hidden" aria-label={label} disabled={disabled} multiple={multiple} accept={accept} capture={capture} onChange={(event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = "";
      if (files.length) onSelect(files);
    }} />
    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => input.current?.click()}>{camera && <Camera className="size-3.5" />}{label}</Button>
  </>;
}
