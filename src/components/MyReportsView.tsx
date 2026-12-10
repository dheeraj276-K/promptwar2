import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Edit3, FileText, Search, X } from 'lucide-react';
import {
  CAMPUS_ZONES,
  ITEM_CATEGORIES,
  ItemCategory,
  ItemReport,
  ReportStatus,
  ReportType,
} from '../types/domain';
import { SmartImage } from './SmartImage';

interface MyReportsViewProps {
  reports: ItemReport[];
  currentUid: string;
  onSelectReport: (report: ItemReport) => void;
  onEditReport: (
    report: ItemReport,
    updates: {
      itemName: string;
      category: ItemCategory;
      description: string;
      campusArea: string;
      primaryColor?: string;
      brandOrModel?: string;
    }
  ) => Promise<void>;
  onUpdateStatus: (report: ItemReport, status: ReportStatus) => Promise<void>;
  onNavigateReport: (type: ReportType) => void;
}

const PAGE_SIZE = 6;

export function MyReportsView({
  reports,
  currentUid,
  onSelectReport,
  onEditReport,
  onUpdateStatus,
  onNavigateReport,
}: MyReportsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | ReportType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ReportStatus>('all');
  const [page, setPage] = useState(1);

  const [editingReport, setEditingReport] = useState<ItemReport | null>(null);
  const [editItemName, setEditItemName] = useState('');
  const [editCategory, setEditCategory] = useState<ItemCategory>('Bags');
  const [editDescription, setEditDescription] = useState('');
  const [editCampusArea, setEditCampusArea] = useState('');
  const [editColor, setEditColor] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmArchive, setConfirmArchive] = useState<ItemReport | null>(null);
  const editNameInputRef = useRef<HTMLInputElement>(null);
  const archiveCancelBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!editingReport && !confirmArchive) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    if (editingReport) {
      editNameInputRef.current?.focus();
    } else if (confirmArchive) {
      archiveCancelBtnRef.current?.focus();
    }

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setEditingReport(null);
        setConfirmArchive(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [editingReport, confirmArchive]);

  const myReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports
      .filter((r) => r.reporterId === currentUid)
      .filter((r) => (typeFilter === 'all' ? true : r.type === typeFilter))
      .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter))
      .filter((r) =>
        q
          ? r.itemName.toLowerCase().includes(q) ||
            r.reportCode.toLowerCase().includes(q) ||
            r.campusArea.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [reports, currentUid, typeFilter, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(myReports.length / PAGE_SIZE));
  const pagedReports = myReports.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openEditor = (report: ItemReport) => {
    setEditError(null);
    setEditingReport(report);
    setEditItemName(report.itemName);
    setEditCategory(report.category);
    setEditDescription(report.description);
    setEditCampusArea(report.campusArea);
    setEditColor(report.primaryColor || '');
    setEditBrand(report.brandOrModel || '');
  };

  const handleSaveEdit = async () => {
    if (!editingReport) return;
    if (editItemName.trim().length < 2) {
      setEditError('Item Name must be at least 2 characters.');
      editNameInputRef.current?.focus();
      return;
    }
    if (editDescription.trim().length < 10) {
      setEditError('Description must be at least 10 characters.');
      return;
    }
    setEditError(null);
    setSavingEdit(true);
    try {
      await onEditReport(editingReport, {
        itemName: editItemName.trim(),
        category: editCategory,
        description: editDescription.trim(),
        campusArea: editCampusArea.trim(),
        primaryColor: editColor.trim() || undefined,
        brandOrModel: editBrand.trim() || undefined,
      });
      setEditingReport(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save report changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <section aria-labelledby="my-reports-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id="my-reports-heading"
            className="text-2xl font-display font-semibold text-slate-900"
          >
            My Reports
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Track report statuses, update open item descriptions, or archive resolved filings.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onNavigateReport('lost')}
            className="px-3.5 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 transition-colors"
          >
            New Lost Report
          </button>
          <button
            type="button"
            onClick={() => onNavigateReport('found')}
            className="px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 transition-colors"
          >
            New Found Report
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-6 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
          <label htmlFor="my-reports-search" className="sr-only">
            Search my reports
          </label>
          <input
            id="my-reports-search"
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by item name, report code, or campus zone..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="my-reports-type" className="sr-only">
            Filter by type
          </label>
          <select
            id="my-reports-type"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as 'all' | ReportType);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">All Types</option>
            <option value="lost">Lost Reports</option>
            <option value="found">Found Reports</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="my-reports-status" className="sr-only">
            Filter by status
          </label>
          <select
            id="my-reports-status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | ReportStatus);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="matched">Matched</option>
            <option value="verifying">Verifying</option>
            <option value="recovered">Recovered</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        Showing {myReports.length} personal report(s).
      </p>

      {/* Reports List */}
      {pagedReports.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <FileText className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <div className="text-sm font-medium text-slate-900">No personal reports found</div>
          <p className="text-xs text-slate-600">Submit a lost or found report to manage it here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {pagedReports.map((report) => {
            const canEdit = report.status === 'open' || report.status === 'matched';
            return (
              <article
                key={report.id}
                className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  <SmartImage
                    src={report.imageUrl}
                    alt={report.itemName}
                    className="w-16 h-16 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-slate-600 tabular-nums">
                      {report.type.toUpperCase()} · {report.reportCode} · {report.category} ·
                      Status: <strong className="text-slate-800">{report.status}</strong>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 truncate mt-0.5">
                      {report.itemName}
                    </h3>
                    <p className="text-xs text-slate-600 truncate mt-0.5">{report.campusArea}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectReport(report)}
                    className="px-3 py-1.5 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
                  >
                    Inspect
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditor(report)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit
                    </button>
                  )}
                  {report.status !== 'archived' && report.status !== 'recovered' && (
                    <button
                      type="button"
                      onClick={() => setConfirmArchive(report)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 border border-red-200 text-red-700 text-xs font-medium rounded-lg hover:bg-red-50"
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      Archive
                    </button>
                  )}
                </div>
              </article>
            );
          })}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
              <span className="tabular-nums">
                Page {page} of {totalPages} ({myReports.length} reports)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Edit Report Modal */}
      {editingReport && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-report-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3
                id="edit-report-title"
                className="text-lg font-display font-semibold text-slate-900"
              >
                Edit Report ({editingReport.reportCode})
              </h3>
              <button
                type="button"
                onClick={() => setEditingReport(null)}
                aria-label="Close edit report dialog"
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="edit-item-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Item Name
                </label>
                <input
                  ref={editNameInputRef}
                  id="edit-item-name"
                  type="text"
                  value={editItemName}
                  aria-invalid={editItemName.trim().length < 2}
                  aria-describedby={editError ? 'edit-report-error' : undefined}
                  onChange={(e) => setEditItemName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-cat"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="edit-cat"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as ItemCategory)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    {ITEM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="edit-area"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Campus Area
                  </label>
                  <select
                    id="edit-area"
                    value={editCampusArea}
                    onChange={(e) => setEditCampusArea(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    {CAMPUS_ZONES.map((z) => (
                      <option key={z.id} value={z.name}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-color"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Primary Color
                  </label>
                  <input
                    id="edit-color"
                    type="text"
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-brand"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Brand / Model
                  </label>
                  <input
                    id="edit-brand"
                    type="text"
                    value={editBrand}
                    onChange={(e) => setEditBrand(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="edit-desc"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Description (minimum 10 characters)
                </label>
                <textarea
                  id="edit-desc"
                  rows={3}
                  value={editDescription}
                  aria-invalid={editDescription.trim().length < 10}
                  aria-describedby={editError ? 'edit-report-error' : undefined}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              {editError && (
                <p id="edit-report-error" className="text-xs text-red-700" role="alert">
                  {editError}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingReport(null)}
                className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => void handleSaveEdit()}
                className="px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Confirmation Modal */}
      {confirmArchive && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="archive-confirm-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 id="archive-confirm-title" className="text-base font-semibold text-slate-900">
                Archive Report {confirmArchive.reportCode}?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmArchive(null)}
                aria-label="Close archive confirmation dialog"
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Archiving removes &ldquo;{confirmArchive.itemName}&rdquo; from active AI match scans
              while preserving the audit record.
            </p>
            <div className="flex justify-end gap-2">
              <button
                ref={archiveCancelBtnRef}
                type="button"
                onClick={() => setConfirmArchive(null)}
                className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmArchive;
                  setConfirmArchive(null);
                  void onUpdateStatus(target, 'archived');
                }}
                className="px-4 py-2 bg-red-700 text-white text-xs font-semibold rounded-lg hover:bg-red-800 focus:outline-none focus:ring-2 focus:ring-red-600"
              >
                Confirm Archive
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
