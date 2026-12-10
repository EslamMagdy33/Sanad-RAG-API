import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, CloudUpload, FileText, Layers, Loader2, MessageSquare, Search, Trash2 } from "lucide-react";
import { deleteDocument, listDocuments, uploadDocument, type DocumentDto } from "../api/documents";
import { errorKey } from "../api/errors";
import { useI18n } from "../i18n/LanguageContext";
import { useToast } from "../components/Toast";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { SkeletonRows } from "../components/Skeleton";
import { StatusBadge } from "../components/StatusBadge";
import { formatBytes, formatDate } from "../utils/format";
import { validateDocumentFile } from "../utils/validation";

const POLL_INTERVAL_MS = 3000;
const PAGE_SIZE = 10;

type SortKey = "name" | "size" | "date";
type SortState = { key: SortKey; dir: "asc" | "desc" };

export function DocumentsPage() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [docs, setDocs] = useState<DocumentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState>({ key: "date", dir: "desc" });
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [pendingDelete, setPendingDelete] = useState<DocumentDto | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocuments());
      setError(null);
    } catch (err) {
      setError(t(errorKey(err, "err.loadDocs")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // polling كل 3 ثواني بس لو فيه مستندات لسه بتتعالج
  const hasInFlight = useMemo(
    () => docs.some((d) => d.status === "Pending" || d.status === "Processing"),
    [docs],
  );

  useEffect(() => {
    if (!hasInFlight) return;
    const id = window.setInterval(refresh, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [hasInFlight, refresh]);

  // اختصار: Ctrl + K يركّز على البحث
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const stats = useMemo(
    () => ({
      total: docs.length,
      ready: docs.filter((d) => d.status === "Ready").length,
      inFlight: docs.filter((d) => d.status === "Pending" || d.status === "Processing").length,
      pages: docs.reduce((sum, d) => sum + (d.pageCount ?? 0), 0),
    }),
    [docs],
  );

  const sortedDocs = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = term ? docs.filter((d) => d.fileName.toLowerCase().includes(term)) : docs;
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sort.key === "name") return a.fileName.localeCompare(b.fileName) * factor;
      if (sort.key === "size") return (a.sizeBytes - b.sizeBytes) * factor;
      return (new Date(a.uploadedAt).getTime() - new Date(b.uploadedAt).getTime()) * factor;
    });
  }, [docs, query, sort]);

  const visibleDocs = sortedDocs.slice(0, limit);

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "name" ? "asc" : "desc" },
    );
  }

  function sortIndicator(key: SortKey): string {
    if (sort.key !== key) return "";
    return sort.dir === "asc" ? " ↑" : " ↓";
  }

  function ariaSort(key: SortKey): "ascending" | "descending" | "none" {
    if (sort.key !== key) return "none";
    return sort.dir === "asc" ? "ascending" : "descending";
  }

  /** بيرفع الملفات واحد ورا التاني، وكل ملف ليه رسالته */
  async function handleFiles(files: File[]) {
    if (files.length === 0) return;

    setUploading(true);
    let done = 0;
    setProgress({ done, total: files.length });

    for (const file of files) {
      const problem = validateDocumentFile(file);
      if (problem) {
        toast.error(`${file.name}: ${t(problem)}`);
      } else {
        try {
          await uploadDocument(file);
          toast.success(t("toast.uploaded", { name: file.name }));
        } catch (err) {
          toast.error(`${file.name}: ${t(errorKey(err, "err.uploadFailed"))}`);
        }
      }
      done += 1;
      setProgress({ done, total: files.length });
    }

    setUploading(false);
    setProgress(null);
    await refresh();
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    handleFiles(Array.from(e.dataTransfer.files));
  }

  function handleDelete(doc: DocumentDto) {
    setPendingDelete(doc);
  }

  async function performDelete(doc: DocumentDto) {
    setDeletingId(doc.id);
    try {
      await deleteDocument(doc.id);
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      toast.success(t("toast.deleted"));
    } catch (err) {
      toast.error(t(errorKey(err, "err.deleteFailed")));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <>
      <ConfirmDialog
        open={pendingDelete !== null}
        icon={Trash2}
        danger
        title={t("confirm.deleteTitle")}
        text={t("confirm.deleteText", { name: pendingDelete?.fileName ?? "" })}
        confirmLabel={t("confirm.yesDelete")}
        cancelLabel={t("confirm.cancel")}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const doc = pendingDelete;
          setPendingDelete(null);
          if (doc) performDelete(doc);
        }}
      />

      <div className="page-head">
        <div>
          <h1 className="page-title">{t("docs.title")}</h1>
          <p className="page-sub">{t("docs.sub")}</p>
        </div>
      </div>

      <div
        className={`card drop ${dragging ? "active" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div className="drop-icon">
          <CloudUpload size={34} />
        </div>
        <h2 className="drop-title">{t("docs.dropTitle")}</h2>
        <p className="muted drop-sub">{t("docs.dropSub")}</p>
        <div className="drop-actions">
          <button
            type="button"
            className="btn btn-brand"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? (
              <>
                <span className="spinner" /> {t("docs.uploading")}
                {progress && <span className="progress-count">{` ${progress.done}/${progress.total}`}</span>}
              </>
            ) : (
              t("docs.choose")
            )}
          </button>
        </div>
        <p className="drop-hint muted">{t("docs.hint")}</p>

        <input
          ref={inputRef}
          type="file"
          hidden
          multiple
          accept=".pdf,.txt,application/pdf,text/plain"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            handleFiles(files);
          }}
        />
      </div>

      <div className="stats">
        <StatCard icon={<FileText size={22} />} value={stats.total} label={t("docs.statTotal")} />
        <StatCard icon={<CheckCircle2 size={22} />} value={stats.ready} label={t("docs.statReady")} />
        <StatCard icon={<Loader2 size={22} />} value={stats.inFlight} label={t("docs.statInFlight")} />
        <StatCard icon={<Layers size={22} />} value={stats.pages} label={t("docs.statPages")} />
      </div>

      {error && <div role="alert" className="alert alert-error page-alert">{error}</div>}

      <div className="card table-card">
        <div className="table-toolbar">
          <label className="search-box">
            <Search size={18} />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE_SIZE);
              }}
              placeholder={t("docs.search")}
              aria-label={t("docs.search")}
              title={t("docs.shortcutHint")}
            />
          </label>
        </div>

        <div className="table-wrap">
          {loading ? (
            <SkeletonRows rows={4} />
          ) : docs.length === 0 ? (
            <div className="empty">{t("docs.empty")}</div>
          ) : sortedDocs.length === 0 ? (
            <div className="empty">{t("docs.noResults")}</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th aria-sort={ariaSort("name")}>
                    <button type="button" className="sort-btn" onClick={() => toggleSort("name")}>
                      {t("docs.colName")}
                      {sortIndicator("name")}
                    </button>
                  </th>
                  <th aria-sort={ariaSort("size")}>
                    <button type="button" className="sort-btn" onClick={() => toggleSort("size")}>
                      {t("docs.colSize")}
                      {sortIndicator("size")}
                    </button>
                  </th>
                  <th>{t("docs.colPages")}</th>
                  <th>{t("docs.colStatus")}</th>
                  <th aria-sort={ariaSort("date")}>
                    <button type="button" className="sort-btn" onClick={() => toggleSort("date")}>
                      {t("docs.colUploaded")}
                      {sortIndicator("date")}
                    </button>
                  </th>
                  <th>{t("docs.colActions")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleDocs.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      <div className="file-name en">{doc.fileName}</div>
                      <div className="file-meta en">{doc.contentType}</div>
                    </td>
                    <td>{formatBytes(doc.sizeBytes)}</td>
                    <td>{doc.pageCount ?? "—"}</td>
                    <td>
                      <StatusBadge status={doc.status} />
                      {doc.status === "Failed" && doc.failureReason && (
                        <div className="fail-reason">{t("docs.failureNote")}: {doc.failureReason}</div>
                      )}
                    </td>
                    <td>{formatDate(doc.uploadedAt, lang)}</td>
                    <td>
                      <div className="row-actions">
                        {doc.status === "Ready" && (
                          <Link to={`/chat?documentId=${doc.id}`} className="btn btn-outline btn-sm">
                            <MessageSquare size={16} /> {t("docs.ask")}
                          </Link>
                        )}
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => handleDelete(doc)}
                          disabled={deletingId === doc.id}
                          aria-label={`${t("docs.delete")} ${doc.fileName}`}
                          title={t("docs.delete")}
                        >
                          {deletingId === doc.id ? <Loader2 size={18} className="spin" /> : <Trash2 size={18} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {!loading && sortedDocs.length > limit && (
          <div className="show-more">
            <button type="button" className="btn btn-outline" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
              {t("docs.showMore")}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function StatCard({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return (
    <div className="card stat">
      <div className="stat-icon">{icon}</div>
      <div>
        <div className="stat-value">{value}</div>
        <div className="stat-label">{label}</div>
      </div>
    </div>
  );
}
