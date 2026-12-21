"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  Plus,
  Trash2,
  Search,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  ArrowLeft,
  ClipboardList,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Package,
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

interface StoreInventoryItem {
  id: string;
  store: string;
  style_code: string;
  sku: string | null;
  current_stock: number;
  style_name?: string;
  description?: string;
  price?: number;
}

interface DraftLineItem {
  style_code: string;
  sku: string;
  description: string;
  current_stock: number;
  requested_qty: number;
}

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

export default function ReplenishmentPage() {
  const [inventory, setInventory] = useState<StoreInventoryItem[]>([]);
  const [requests, setRequests] = useState<ReplenishmentRequest[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Form States
  const [selectedStore, setSelectedStore] = useState<string>(STORES[2]);
  const [requestedBy, setRequestedBy] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedProduct, setSelectedProduct] = useState<StoreInventoryItem | null>(null);
  const [itemQty, setItemQty] = useState<number>(10);
  const [draftItems, setDraftItems] = useState<DraftLineItem[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Queue Filter, Expand & Multi-Select States
  const [filterStore, setFilterStore] = useState<string>("All Stores");
  const [filterStatus, setFilterStatus] = useState<"ALL" | "PENDING" | "APPROVED">("ALL");
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkApproving, setBulkApproving] = useState<boolean>(false);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      let allInv: any[] = [];
      let page = 0;
      let more = true;
      while (more) {
        const { data, error } = await supabase
          .from("store_inventory")
          .select("*")
          .range(page * 1000, (page + 1) * 1000 - 1);
        if (error) throw error;
        if (data && data.length > 0) {
          allInv = [...allInv, ...data];
          if (data.length < 1000) more = false;
          page++;
        } else {
          more = false;
        }
      }

      let allProds: any[] = [];
      let prodPage = 0;
      let moreProds = true;
      while (moreProds) {
        const { data, error } = await supabase
          .from("products")
          .select("*")
          .range(prodPage * 1000, (prodPage + 1) * 1000 - 1);
        if (error) throw error;
        if (data && data.length > 0) {
          allProds = [...allProds, ...data];
          if (data.length < 1000) moreProds = false;
          prodPage++;
        } else {
          moreProds = false;
        }
      }

      const prodMap = new Map<string, any>();
      allProds.forEach((p) => {
        if (p.style_code) prodMap.set(String(p.style_code).trim().toLowerCase(), p);
        if (p.sku) prodMap.set(String(p.sku).trim().toLowerCase(), p);
      });

      const enrichedInv: StoreInventoryItem[] = allInv.map((row) => {
        const codeKey = String(row.style_code || "").trim().toLowerCase();
        const skuKey = String(row.sku || "").trim().toLowerCase();
        const matched = prodMap.get(codeKey) || prodMap.get(skuKey) || {};
        return {
          id: String(row.id),
          store: String(row.store || "").trim(),
          style_code: String(row.style_code || "").trim(),
          sku: row.sku ? String(row.sku).trim() : null,
          current_stock: Number(row.current_stock) || 0,
          style_name: row.style_name || matched.style_name || row.style_code,
          description: row.description || matched.description || matched.style_name || row.style_code,
          price: Number(row.price || matched.price || matched.srp || 0),
        };
      });

      setInventory(enrichedInv);

      const { data: reqData, error: reqErr } = await supabase
        .from("replenishment_requests")
        .select("*, replenishment_request_items(*)")
        .order("created_at", { ascending: false });

      if (reqErr) throw reqErr;
      setRequests((reqData as ReplenishmentRequest[]) || []);
    } catch (err) {
      console.error("Failed to load replenishment data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const matchingProducts = useMemo(() => {
    const storeNorm = selectedStore.toLowerCase().trim();
    const q = searchQuery.toLowerCase().trim();

    return inventory
      .filter((item) => {
        if (item.store.toLowerCase().trim() !== storeNorm) return false;
        if (!q) return true;
        return (
          item.style_code.toLowerCase().includes(q) ||
          (item.sku && item.sku.toLowerCase().includes(q)) ||
          (item.description && item.description.toLowerCase().includes(q)) ||
          (item.style_name && item.style_name.toLowerCase().includes(q))
        );
      })
      .slice(0, 25);
  }, [inventory, selectedStore, searchQuery]);

  const handleAddDraftItem = () => {
    if (!selectedProduct || itemQty <= 0) return;

    setDraftItems((prev) => {
      const existingIdx = prev.findIndex(
        (d) => d.style_code.toLowerCase() === selectedProduct.style_code.toLowerCase()
      );
      if (existingIdx !== -1) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          requested_qty: updated[existingIdx].requested_qty + itemQty,
        };
        return updated;
      }
      return [
        ...prev,
        {
          style_code: selectedProduct.style_code,
          sku: selectedProduct.sku || "-",
          description: selectedProduct.description || selectedProduct.style_name || selectedProduct.style_code,
          current_stock: selectedProduct.current_stock,
          requested_qty: itemQty,
        },
      ];
    });

    setSelectedProduct(null);
    setSearchQuery("");
    setItemQty(10);
  };

  const handleUpdateDraftQty = (index: number, newQty: number) => {
    if (newQty <= 0) return;
    setDraftItems((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], requested_qty: newQty };
      return updated;
    });
  };

  const handleRemoveDraftItem = (index: number) => {
    setDraftItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (draftItems.length === 0) {
      alert("Please add at least one product to replenish.");
      return;
    }

    setSubmitting(true);
    try {
      const { data: reqHeader, error: headerErr } = await supabase
        .from("replenishment_requests")
        .insert({
          store: selectedStore,
          requested_by: requestedBy.trim() || null,
          notes: notes.trim() || null,
          status: "PENDING",
        })
        .select()
        .single();

      if (headerErr) throw headerErr;

      const linePayloads = draftItems.map((item) => ({
        request_id: reqHeader.id,
        style_code: item.style_code,
        sku: item.sku !== "-" ? item.sku : null,
        description: item.description,
        requested_qty: item.requested_qty,
      }));

      const { error: linesErr } = await supabase
        .from("replenishment_request_items")
        .insert(linePayloads);

      if (linesErr) throw linesErr;

      setDraftItems([]);
      setRequestedBy("");
      setNotes("");
      await fetchData();
      alert(
        `Replenishment request ${formatTrackingId(reqHeader.tracking_no)} submitted for ${selectedStore}!`
      );
    } catch (err: any) {
      console.error("Failed to submit replenishment request:", err);
      alert(err?.message || "Failed to submit replenishment request.");
    } finally {
      setSubmitting(false);
    }
  };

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
    if (req.requested_by) {
      doc.text(`Requested By: ${req.requested_by}`, 14, 50);
    }
    if (req.notes) {
      doc.text(`Notes: ${req.notes}`, 14, req.requested_by ? 56 : 50);
    }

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
    const now = new Date().toISOString();

    const { error: statusErr } = await supabase
      .from("replenishment_requests")
      .update({
        status: "APPROVED",
        completed_at: now,
      })
      .eq("id", req.id);

    if (statusErr) throw statusErr;
  };

  const handleMarkApproved = async (req: ReplenishmentRequest) => {
    const trackingId = formatTrackingId(req.tracking_no);
    const confirmed = confirm(
      `Mark ${trackingId} (${req.store}) as APPROVED?\n(Status update only — inventory stock will not be changed.)`
    );
    if (!confirmed) return;

    setProcessingId(req.id);
    try {
      await approveSingleRequest(req);
      setSelectedIds((prev) => prev.filter((id) => id !== req.id));
      await fetchData();
      alert(`${trackingId} marked as APPROVED.`);
    } catch (err: any) {
      console.error("Failed to mark as approved:", err);
      alert(err?.message || "Failed to update request status.");
    } finally {
      setProcessingId(null);
    }
  };

  const handleBulkApproveSelected = async () => {
    const targets = requests.filter((r) => selectedIds.includes(r.id) && r.status === "PENDING");
    if (targets.length === 0) return;

    const confirmed = confirm(
      `Mark ${targets.length} selected request(s) as APPROVED?\n(Status update only — inventory stock will not be changed.)`
    );
    if (!confirmed) return;

    setBulkApproving(true);
    try {
      for (const req of targets) {
        await approveSingleRequest(req);
      }
      setSelectedIds([]);
      await fetchData();
      alert(`${targets.length} replenishment request(s) marked as APPROVED.`);
    } catch (err: any) {
      console.error("Bulk approval failed:", err);
      alert(err?.message || "One or more requests failed to update.");
    } finally {
      setBulkApproving(false);
    }
  };

  const stats = useMemo(() => {
    const pending = requests.filter((r) => r.status === "PENDING").length;
    const approved = requests.filter((r) => r.status === "APPROVED").length;
    return { total: requests.length, pending, approved };
  }, [requests]);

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
      const idsToAdd = pendingInView.map((r) => r.id);
      setSelectedIds((prev) => Array.from(new Set([...prev, ...idsToAdd])));
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const totalDraftPcs = draftItems.reduce((sum, i) => sum + i.requested_qty, 0);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-4 md:px-6 md:py-5">
      <div className="max-w-[1440px] mx-auto space-y-4">
        {/* COMPACT TOP BAR */}
        <header className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/70 border border-slate-800/80 rounded-2xl px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-500/15 border border-indigo-500/30 rounded-xl text-indigo-400">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base md:text-lg font-bold tracking-tight text-white leading-tight">
                Stock Replenishment
              </h1>
              <p className="text-[11px] text-slate-400">
                Request restocks, export PDF picklists &amp; approve batches
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Compact Status Pills */}
            <div className="hidden sm:flex items-center gap-1.5 mr-2 text-[11px] font-mono">
              <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                Total <strong className="text-white ml-1">{stats.total}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300">
                Pending <strong className="text-amber-200 ml-1">{stats.pending}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
                Approved <strong className="text-emerald-200 ml-1">{stats.approved}</strong>
              </span>
            </div>

            <Link
              href="/inventory"
              className="flex items-center gap-1.5 bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700/80 font-semibold px-3 py-1.5 rounded-xl text-xs transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Inventory</span>
            </Link>
          </div>
        </header>

        {/* 2-COLUMN COMPACT WORKSPACE */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT: NEW REQUEST BUILDER */}
          <form
            onSubmit={handleSubmitRequest}
            className="lg:col-span-5 bg-slate-900/70 border border-slate-800/80 rounded-2xl p-4 space-y-3.5 shadow-xl lg:sticky lg:top-4"
          >
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
              <h2 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Package className="w-4 h-4 text-indigo-400" />
                New Request
              </h2>
              <span className="text-[11px] font-mono text-slate-400">
                {draftItems.length} item{draftItems.length === 1 ? "" : "s"} •{" "}
                <span className="text-indigo-300 font-bold">{totalDraftPcs} pcs</span>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Store *</label>
                <select
                  value={selectedStore}
                  onChange={(e) => {
                    setSelectedStore(e.target.value);
                    setSelectedProduct(null);
                    setDraftItems([]);
                  }}
                  className="w-full bg-slate-950 border border-slate-800 text-xs px-3 py-2 rounded-xl text-white font-semibold cursor-pointer focus:outline-none focus:border-indigo-500"
                >
                  {STORES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Requested By</label>
                <input
                  type="text"
                  placeholder="Name (optional)"
                  value={requestedBy}
                  onChange={(e) => setRequestedBy(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 text-xs px-3 py-2 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Weekend restock"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 text-xs px-3 py-2 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* COMPACT PRODUCT SEARCH + ADD */}
            <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3 space-y-2.5">
              <div className="flex gap-2 items-end">
                <div className="flex-1 min-w-0">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                    Add Product
                  </label>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-500" />
                    <input
                      type="text"
                      placeholder="Style code, SKU, or desc..."
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSelectedProduct(null);
                      }}
                      className="w-full bg-slate-900 border border-slate-800 text-xs pl-8 pr-2.5 py-2 rounded-lg text-white font-mono focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div className="w-16">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={itemQty}
                    onChange={(e) => setItemQty(Number(e.target.value))}
                    className="w-full bg-slate-900 border border-slate-800 text-xs px-2 py-2 rounded-lg text-white font-mono font-bold text-center focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <button
                  type="button"
                  disabled={!selectedProduct || itemQty <= 0}
                  onClick={handleAddDraftItem}
                  className="flex items-center justify-center gap-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-3 py-2 rounded-lg text-xs transition cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {!selectedProduct && searchQuery.trim().length > 0 && (
                <div className="max-h-40 overflow-y-auto border border-slate-800 rounded-lg bg-slate-950 divide-y divide-slate-900">
                  {matchingProducts.length === 0 ? (
                    <p className="p-2.5 text-[11px] text-slate-500 italic">No match in {selectedStore}.</p>
                  ) : (
                    matchingProducts.map((p) => (
                      <div
                        key={p.id}
                        onClick={() => {
                          setSelectedProduct(p);
                          setSearchQuery(`${p.style_code} — ${p.description}`);
                        }}
                        className="px-2.5 py-2 hover:bg-slate-900 cursor-pointer flex items-center justify-between gap-2 text-[11px] font-mono"
                      >
                        <div className="truncate">
                          <span className="text-emerald-400 font-bold">{p.style_code}</span>
                          <span className="text-slate-300 font-sans ml-1.5">{p.description}</span>
                        </div>
                        <span
                          className={`shrink-0 font-bold ${
                            p.current_stock <= 0
                              ? "text-rose-400"
                              : p.current_stock <= 5
                              ? "text-amber-400"
                              : "text-indigo-300"
                          }`}
                        >
                          {p.current_stock}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {selectedProduct && (
                <div className="text-[11px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2">
                  <span className="truncate">
                    <strong>{selectedProduct.style_code}</strong> • {selectedProduct.description}
                  </span>
                  <span className="shrink-0">Avail: {selectedProduct.current_stock}</span>
                </div>
              )}
            </div>

            {/* DRAFT ITEMS LIST */}
            <div className="border border-slate-800/80 rounded-xl overflow-hidden bg-slate-950/50">
              {draftItems.length === 0 ? (
                <div className="py-7 text-center text-[11px] text-slate-500 italic">
                  Search &amp; add products above to build your request.
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/60">
                  {draftItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-900/50 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-mono">
                          <span className="text-emerald-400 font-bold text-[11px]">{item.style_code}</span>
                          {item.sku !== "-" && (
                            <span className="text-blue-400 text-[10px]">({item.sku})</span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-300 truncate">{item.description}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min={1}
                          value={item.requested_qty}
                          onChange={(e) => handleUpdateDraftQty(idx, Number(e.target.value))}
                          className="w-14 bg-slate-900 border border-slate-700 px-1.5 py-1 rounded-md text-center text-white font-mono text-xs font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveDraftItem(idx)}
                          className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer transition"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || draftItems.length === 0}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-slate-950 font-black rounded-xl text-xs transition cursor-pointer shadow-lg shadow-emerald-950/40"
            >
              {submitting ? "Submitting..." : `Submit Request (${draftItems.length} item${draftItems.length === 1 ? "" : "s"})`}
            </button>
          </form>

          {/* RIGHT: COMPACT REQUESTS QUEUE */}
          <section className="lg:col-span-7 bg-slate-900/70 border border-slate-800/80 rounded-2xl p-4 space-y-3.5 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800/80 pb-3">
              <div className="flex items-center gap-2.5">
                <h2 className="text-xs font-bold text-white uppercase tracking-wider">Requests Queue</h2>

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
                  className="bg-slate-950 border border-slate-800 text-[11px] px-2.5 py-1.5 rounded-lg text-white font-semibold cursor-pointer focus:outline-none focus:border-indigo-500"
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
                          ? "bg-indigo-600 text-white shadow"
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
              <div className="py-16 text-center text-slate-500 text-xs">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-indigo-500 mb-2" />
                Loading requests...
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="py-14 text-center text-slate-500 italic text-xs">
                No replenishment requests match your filter.
              </div>
            ) : (
              <div className="space-y-2 max-h-[72vh] overflow-y-auto pr-1">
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
                      {/* COMPACT SUMMARY ROW */}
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
                                <span className="font-semibold text-white text-xs truncate">
                                  {req.store}
                                </span>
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
                            className="flex items-center gap-1 bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer transition"
                          >
                            <FileText className="w-3 h-3" />
                            <span>PDF</span>
                          </button>

                          {req.status === "PENDING" && (
                            <button
                              type="button"
                              disabled={processingId === req.id || bulkApproving}
                              onClick={() => handleMarkApproved(req)}
                              className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-black px-2.5 py-1.5 rounded-lg text-[10px] cursor-pointer transition"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>{processingId === req.id ? "..." : "Approve"}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* EXPANDABLE LINE ITEMS TABLE */}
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
                                  <td className="py-1.5 px-2 text-slate-300 font-sans">
                                    {line.description || "-"}
                                  </td>
                                  <td className="py-1.5 pl-2 text-right font-bold text-white">
                                    {line.requested_qty}
                                  </td>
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
        </div>
      </div>
    </div>
  );
}