import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get, post, uploadFile } from "../../../../services/api";
import FilePicker from "../../../../components/Attachments/FilePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const api = "method/erpnext_ui.job_card_activity";

export default function JobCardActivities({ jobCard, onSaved }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState([]);
  const [links, setLinks] = useState([]);
  const [link, setLink] = useState("");
  const [activity, setActivity] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (start = 0) => {
    setLoading(true);
    try {
      const result = (await get(`${api}.list_activities`, { job_card: jobCard, start })).message;
      setRows(previous => start ? [...previous, ...result.activities] : result.activities);
      setHasMore(result.has_more);
    } catch (e) { setError(e.message || t("common.error")); }
    finally { setLoading(false); }
  }, [jobCard, t]);

  useEffect(() => {
    // Fetch the activity feed when this tab opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const addLink = () => {
    try {
      const value = new URL(link.trim());
      if (!["http:", "https:"].includes(value.protocol) || value.username || value.password) throw new Error();
      setLinks(previous => [...previous, value.href]); setLink(""); setError("");
    } catch { setError(t("attachments.invalidLink")); }
  };

  const save = async () => {
    setBusy(true); setError("");
    try {
      let id = activity;
      if (!id) {
        id = (await post(`${api}.create_activity`, { job_card: jobCard, description })).message.name;
        setActivity(id);
      }
      for (let i = 0; i < files.length; i++) {
        const body = new FormData(); body.append("activity", id); body.append("file", files[i]);
        await uploadFile(`${api}.add_attachment`, body);
        setFiles(previous => previous.slice(1));
      }
      for (let i = 0; i < links.length; i++) {
        await post(`${api}.add_attachment`, { activity: id, url: links[i] });
        setLinks(previous => previous.slice(1));
      }
      setDescription(""); setActivity(""); setLink(""); onSaved?.();
      await load();
    } catch (e) { setError(e.message || t("production.activitySaveFailed")); }
    finally { setBusy(false); }
  };

  return <div className="space-y-5">
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{t("production.logActivity")}</h3>
      <label className="block text-sm" htmlFor="job-activity-description">{t("production.activityDescription")}</label>
      <textarea id="job-activity-description" className="min-h-20 w-full rounded-md border border-input bg-background p-2 text-sm" maxLength={5000} value={description} disabled={busy || !!activity} onChange={e => setDescription(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <FilePicker label={t("attachments.addFiles")} multiple disabled={busy} onSelect={selected => setFiles(previous => [...previous, ...selected])} />
        <FilePicker camera label={t("attachments.camera")} accept="image/*" capture="environment" disabled={busy} onSelect={selected => setFiles(previous => [...previous, ...selected])} />
      </div>
      <div className="flex flex-wrap gap-2"><Input type="url" className="min-w-0 flex-1" value={link} disabled={busy} placeholder="https://" aria-label={t("attachments.linkUrl")} onChange={e => setLink(e.target.value)} /><Button type="button" variant="outline" disabled={busy || !link.trim()} onClick={addLink}>{t("attachments.addLink")}</Button></div>
      {(files.length > 0 || links.length > 0) && <ul className="space-y-1 text-sm">{files.map((file, index) => <li key={`file-${index}`} className="flex items-center gap-2"><span className="min-w-0 flex-1 break-all">{file.name}</span><Button variant="ghost" size="sm" disabled={busy} onClick={() => setFiles(previous => previous.filter((_, i) => i !== index))}>{t("common.remove")}</Button></li>)}{links.map((url, index) => <li key={`link-${index}`} className="flex items-center gap-2"><span className="min-w-0 flex-1 break-all">{url}</span><Button variant="ghost" size="sm" disabled={busy} onClick={() => setLinks(previous => previous.filter((_, i) => i !== index))}>{t("common.remove")}</Button></li>)}</ul>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {activity && <p className="text-sm text-muted-foreground">{t("production.activityRetry")}</p>}
      <Button onClick={save} disabled={busy || !description.trim() || !!link.trim()}>{busy ? t("common.saving") : activity ? t("common.retry") : t("production.logActivity")}</Button>
    </section>
    <section className="space-y-3 border-t border-border/60 pt-4"><h3 className="text-sm font-semibold">{t("production.activityHistory")}</h3>
      {!loading && !rows.length && <p className="text-sm text-muted-foreground">{t("production.noActivities")}</p>}
      {rows.map(row => <article key={row.name} className="space-y-1 border-b border-border/50 pb-3 text-sm"><div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground"><span>{row.full_name || row.user}</span><time>{row.communication_date || row.creation}</time></div><p className="whitespace-pre-wrap break-words">{row.content}</p>{row.attachments?.map(file => <a key={file.name} className="block break-all text-primary underline" href={file.file_url} target="_blank" rel="noopener noreferrer">{file.file_name}</a>)}</article>)}
      {loading && <p className="text-sm text-muted-foreground">{t("common.loading")}</p>}{hasMore && <Button type="button" variant="outline" disabled={loading} onClick={() => load(rows.length)}>{t("production.moreActivities")}</Button>}
    </section>
  </div>;
}
