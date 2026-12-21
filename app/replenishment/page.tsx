"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { supabase } from "@/lib/supabase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
} from "lucide-react";

const STORES = [
  "Metro Gaisano Ayala Cebu",
  "Metro Gaisano Colon",
  "Metro Gaisano Mandaue",
  "Metro Gaisano Market",
  "Natasha",
  "RML",
  "Landmark Makati",
  "Landmark Nuvali",
  "Landmark Trinoma",
];

interface ReplenishmentRequestItem {
  id: string;
  request_id: string;
  style_code: string;
  sku: string | null;
  description: string | null;
  requested_qty: number;
}

interface ReplenishmentRequest {
  id: string;
  tracking_no: number | null;
  store: string;
  requested_by: string | null;
  notes: string | null;
  status: "PENDING" | "APPROVED";
  created_at: string;
  completed_at: string | null;
  replenishment_request_items: ReplenishmentRequestItem[];
}

const formatTrackingId = (trackingNo: number | null | undefined) => {
  if (!trackingNo) return "RPL-0000";
  return `RPL-${String(trackingNo).padStart(4, "0")}`;
};

export default function ReplenishmentQueue() {
  const [requests, setRequests] = useState<ReplenishmentRequest[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filterStore, setFilterStore] = useState<string>("All Stores");
  const [filterStatus, setFilterStatus] = useState<"ALL" | "PENDING" | "APPROVED">("ALL");
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkApproving, setBulkApproving] = useState<boolean>(false);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("replenishment_requests")
        .select("*, replenishment_request_items(*)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      setRequests((data as ReplenishmentRequest[]) || []);
    } catch (err) {
      console.error("Failed to load replenishment requests:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const handleExportPDF = (req: ReplenishmentRequest) => {
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const items = req.replenishment_request_items || [];
    const totalPcs = items.reduce((sum, i) => sum + Number(i.requested_qty || 0), 0);
    const createdDate = new Date(req.created_at).toLocaleString("en-PH");
    const trackingId = formatTrackingId(req.tracking_no);

    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42);
    doc.text("STOCK REPLENISHMENT REPORT", 14, 18);

    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(`Tracking ID: ${trackingId}`, 14, 26);
    doc.text(`Store: ${req.store}`, 14, 32);
    doc.text(`Status: ${req.status}`, 14, 38);
    doc.text(`Date Requested: ${createdDate}`, 14, 44);
    if (req.requested_by) doc.text(`Requested By: ${req.requested_by}`, 14, 50);
    if (req.notes) doc.text(`Notes: ${req.notes}`, 14, req.requested_by ? 56 : 50);

    const tableStartY = req.requested_by && req.notes ? 62 : req.requested_by || req.notes ? 56 : 50;

    autoTable(doc, {
      startY: tableStartY,
      head: [["#", "Style Code", "SKU", "Description", "Qty Requested"]],
      body: items.map((item, idx) => [
        idx + 1,
        item.style_code,
        item.sku || "-",
        item.description || "-",
        item.requested_qty,
      ]),
      foot: [["", "", "", "TOTAL PIECES", totalPcs]],
      theme: "grid",
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: "bold" },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
      styles: { fontSize: 9, cellPadding: 3 },
      columnStyles: {
        0: { halign: "center", cellWidth: 10 },
        4: { halign: "right", cellWidth: 28 },
      },
    });

    const finalY = (doc as any).lastAutoTable.finalY + 18;
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text("Prepared by: ________________________", 14, finalY);
    doc.text("Approved / Received by: ________________________", 110, finalY);

    const safeStore = req.store.replace(/\s+/g, "_");
    doc.save(`${trackingId}_${safeStore}_${req.created_at.slice(0, 10)}.pdf`);
  };

  // Static status update only — does NOT modify store_inventory or scanned_logs
  const approveSingleRequest = async (req: ReplenishmentRequest) => {
    const { error } = await supabase
      .from("replenishment_requests")
      .update({ status: "APPROVED", completed_at: new Date().toISOString() })
      .eq("id", req.id);
    if (error) throw error;
  };

  const handleMarkApproved = async (req: ReplenishmentRequest) => {
    const trackingId = formatTrackingId(req.tracking_no);
    if (!confirm(`Mark ${trackingId} (${req.store}) as APPROVED?`)) return;

    setProcessingId(req.id);
    try {
      await approveSingleRequest(req);
      setSelectedIds((prev) => prev.filter((id) => id !== req.id));
      await fetchRequests();
    } catch (err: any) {
      alert(err?.message || "Failed to update request status.");
    } finally {
      setProcessingId(null);
    }
  };

  const handleBulkApproveSelected = async () => {
    const targets = requests.filter((r) => selectedIds.includes(r.id) && r.status === "PENDING");
    if (targets.length === 0) return;
    if (!confirm(`Mark ${targets.length} selected request(s) as APPROVED?`)) return;

    setBulkApproving(true);
    try {
      for (const req of targets) await approveSingleRequest(req);
      setSelectedIds([]);
      await fetchRequests();
    } catch (err: any) {
      alert(err?.message || "One or more requests failed to update.");
    } finally {
      setBulkApproving(false);
    }
  };

  const stats = useMemo(
    () => ({
      total: requests.length,
      pending: requests.filter((r) => r.status === "PENDING").length,
      approved: requests.filter((r) => r.status === "APPROVED").length,
    }),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      if (filterStore !== "All Stores" && req.store !== filterStore) return false;
      if (filterStatus !== "ALL" && req.status !== filterStatus) return false;
      return true;
    });
  }, [requests, filterStore, filterStatus]);

  const pendingInView = useMemo(
    () => filteredRequests.filter((r) => r.status === "PENDING"),
    [filteredRequests]
  );

  const allPendingSelected =
    pendingInView.length > 0 && pendingInView.every((r) => selectedIds.includes(r.id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllPending = () => {
    if (allPendingSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pendingInView.some((r) => r.id === id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pendingInView.map((r) => r.id)])));
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <section className="bg-slate-900/70 border border-slate-800/80 rounded-2xl p-4 space-y-3.5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800/80 pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-xs font-bold text-white uppercase tracking-wider">
            Replenishment Requests
          </h2>
          <div className="flex items-center gap-1.5 text-[10px] font-mono">
            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">
              Total <strong className="text-white">{stats.total}</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-300">
              Pending <strong>{stats.pending}</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
              Approved <strong>{stats.approved}</strong>
            </span>
          </div>

          {pendingInView.length > 0 && (
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none bg-slate-950 border border-slate-800 px-2 py-1 rounded-lg">
              <input
                type="checkbox"
                checked={allPendingSelected}
                onChange={toggleSelectAllPending}
                className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0"
              />
              <span>All ({pendingInView.length})</span>
            </label>
          )}

          {selectedIds.length > 0 && (
            <button
              type="button"
              disabled={bulkApproving}
              onClick={handleBulkApproveSelected}
              className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-black px-2.5 py-1 rounded-lg text-[11px] cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{bulkApproving ? "Approving..." : `Approve (${selectedIds.length})`}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={filterStore}
            onChange={(e) => setFilterStore(e.target.value)}
            className="bg-slate-950 border border-slate-800 text-[11px] px-2.5 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
          >
            <option value="All Stores">All Stores</option>
            {STORES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <div className="flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
            {(["ALL", "PENDING", "APPROVED"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setFilterStatus(status)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  filterStatus === status
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {status === "ALL" ? "All" : status === "PENDING" ? "Pending" : "Approved"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-slate-500 text-xs">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-indigo-500 mb-2" />
          Loading requests...
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="py-10 text-center text-slate-500 italic text-xs">
          No replenishment requests match your filter.
        </div>
      ) : (
        <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
          {filteredRequests.map((req) => {
            const items = req.replenishment_request_items || [];
            const totalPcs = items.reduce((sum, i) => sum + Number(i.requested_qty || 0), 0);
            const trackingId = formatTrackingId(req.tracking_no);
            const isSelected = selectedIds.includes(req.id);
            const isExpanded = expandedIds.includes(req.id);

            return (
              <div
                key={req.id}
                className={`bg-slate-950/75 border rounded-xl overflow-hidden transition ${
                  isSelected
                    ? "border-emerald-500/60"
                    : isExpanded
                    ? "border-slate-700"
                    : "border-slate-800/80 hover:border-slate-700/80"
                }`}
              >
                <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {req.status === "PENDING" ? (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOne(req.id)}
                        className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0 cursor-pointer shrink-0"
                      />
                    ) : (
                      <span className="w-3.5 shrink-0" />
                    )}

                    <button
                      type="button"
                      onClick={() => toggleExpand(req.id)}
                      className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      )}

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 px-1.5 py-0.5 rounded">
                            {trackingId}
                          </span>
                          <span className="font-semibold text-white text-xs truncate">{req.store}</span>
                          {req.status === "PENDING" ? (
                            <span className="inline-flex items-center gap-1 bg-amber-500/10 text-amber-400 border border-amber-500/25 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase">
                              <Clock className="w-2.5 h-2.5" /> Pending
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Approved
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 font-mono mt-0.5 truncate">
                          {new Date(req.created_at).toLocaleDateString("en-PH")} • {items.length} item
                          {items.length === 1 ? "" : "s"} ({totalPcs} pcs)
                          {req.requested_by ? ` • ${req.requested_by}` : ""}
                          {req.notes ? ` • "${req.notes}"` : ""}
                        </p>
                      </div>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleExportPDF(req)}
                      className="flex items-center gap-1 bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      <span>PDF</span>
                    </button>

                    {req.status === "PENDING" && (
                      <button
                        type="button"
                        disabled={processingId === req.id || bulkApproving}
                        onClick={() => handleMarkApproved(req)}
                        className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-black px-2.5 py-1.5 rounded-lg text-[10px] cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{processingId === req.id ? "..." : "Approve"}</span>
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-800/80 bg-slate-950 px-3.5 py-2">
                    <table className="w-full text-left text-[11px] font-mono">
                      <thead className="text-slate-500 uppercase text-[9px] border-b border-slate-800/60">
                        <tr>
                          <th className="py-1.5 pr-2">Style Code</th>
                          <th className="py-1.5 px-2">SKU</th>
                          <th className="py-1.5 px-2">Description</th>
                          <th className="py-1.5 pl-2 text-right">Qty</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-900">
                        {items.map((line) => (
                          <tr key={line.id}>
                            <td className="py-1.5 pr-2 text-emerald-400 font-bold">{line.style_code}</td>
                            <td className="py-1.5 px-2 text-blue-400">{line.sku || "-"}</td>
                            <td className="py-1.5 px-2 text-slate-300 font-sans">{line.description || "-"}</td>
                            <td className="py-1.5 pl-2 text-right font-bold text-white">{line.requested_qty}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}