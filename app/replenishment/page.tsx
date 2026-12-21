"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  Boxes,
  Plus,
  Trash2,
  Search,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  ArrowLeft,
  ClipboardList,
  PackageCheck,
  CheckSquare,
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
  status: "PENDING" | "COMPLETED";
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

  // Queue Filter & Multi-Select States
  const [filterStore, setFilterStore] = useState<string>("All Stores");
  const [filterStatus, setFilterStatus] = useState<"ALL" | "PENDING" | "COMPLETED">("ALL");
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCompleting, setBulkCompleting] = useState<boolean>(false);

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
      .slice(0, 30);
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

  // Shared helper to complete one request and update inventory + scanned_logs
  const completeSingleRequest = async (req: ReplenishmentRequest) => {
    const now = new Date().toISOString();
    const logsToInsert: any[] = [];

    for (const line of req.replenishment_request_items) {
      const { data: existing } = await supabase
        .from("store_inventory")
        .select("*")
        .eq("store", req.store)
        .eq("style_code", line.style_code)
        .maybeSingle();

      const qty = Number(line.requested_qty) || 0;

      if (existing) {
        await supabase
          .from("store_inventory")
          .update({
            initial_stock: (Number(existing.initial_stock) || 0) + qty,
            current_stock: (Number(existing.current_stock) || 0) + qty,
            last_replenished_at: now,
          })
          .eq("id", existing.id);
      } else {
        await supabase.from("store_inventory").insert({
          store: req.store,
          style_code: line.style_code,
          sku: line.sku,
          initial_stock: qty,
          current_stock: qty,
          safety_stock: 5,
          last_replenished_at: now,
        });
      }

      const matchedInv = inventory.find(
        (i) =>
          i.store.toLowerCase() === req.store.toLowerCase() &&
          i.style_code.toLowerCase() === line.style_code.toLowerCase()
      );
      const unitPrice = matchedInv?.price || 0;

      logsToInsert.push({
        store: req.store,
        transaction_mode: "delivery",
        style_code: line.style_code,
        sku: line.sku || matchedInv?.sku || "-",
        style_name: matchedInv?.style_name || line.style_code,
        description: line.description || matchedInv?.description || line.style_code,
        color: "-",
        size: "-",
        department: "General",
        price: unitPrice,
        quantity: qty,
        revenue: unitPrice * qty,
        scanned_at: now,
      });
    }

    if (logsToInsert.length > 0) {
      await supabase.from("scanned_logs").insert(logsToInsert);
    }

    const { error: statusErr } = await supabase
      .from("replenishment_requests")
      .update({
        status: "COMPLETED",
        completed_at: now,
      })
      .eq("id", req.id);

    if (statusErr) throw statusErr;
  };

  const handleMarkDelivered = async (req: ReplenishmentRequest) => {
    const trackingId = formatTrackingId(req.tracking_no);
    const confirmed = confirm(
      `Mark ${trackingId} (${req.store}) as COMPLETED / DELIVERED?\nThis will add the requested quantities to store_inventory and log deliveries in scanned_logs.`
    );
    if (!confirmed) return;

    setProcessingId(req.id);
    try {
      await completeSingleRequest(req);
      setSelectedIds((prev) => prev.filter((id) => id !== req.id));
      await fetchData();
      alert(`${trackingId} marked as COMPLETED! Inventory updated for ${req.store}.`);
    } catch (err: any) {
      console.error("Failed to mark as delivered:", err);
      alert(err?.message || "Failed to update inventory for this request.");
    } finally {
      setProcessingId(null);
    }
  };

  const handleBulkCompleteSelected = async () => {
    const targets = requests.filter((r) => selectedIds.includes(r.id) && r.status === "PENDING");
    if (targets.length === 0) return;

    const confirmed = confirm(
      `Mark ${targets.length} selected replenishment request(s) as COMPLETED?\nThis will update store_inventory and log deliveries in scanned_logs for each one.`
    );
    if (!confirmed) return;

    setBulkCompleting(true);
    try {
      for (const req of targets) {
        await completeSingleRequest(req);
      }
      setSelectedIds([]);
      await fetchData();
      alert(`${targets.length} replenishment request(s) marked as COMPLETED.`);
    } catch (err: any) {
      console.error("Bulk completion failed:", err);
      alert(err?.message || "One or more requests failed to complete.");
    } finally {
      setBulkCompleting(false);
    }
  };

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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 space-y-6 flex flex-col">
      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-600/20 border border-indigo-500/30 rounded-xl text-indigo-400">
            <ClipboardList className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">Stock Replenishment</h1>
            <p className="text-xs text-slate-400">
              Select a store, list products needing restock, export PDF picklists, and mark deliveries complete
            </p>
          </div>
        </div>

        <Link
          href="/inventory"
          className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 font-bold px-3.5 py-2 rounded-lg text-xs transition w-fit"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Inventory</span>
        </Link>
      </div>

      {/* NEW REPLENISHMENT REQUEST FORM */}
      <form
        onSubmit={handleSubmitRequest}
        className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-5 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-sm font-bold text-white uppercase tracking-wide flex items-center gap-2">
            <Boxes className="w-4 h-4 text-indigo-400" />
            New Replenishment Request
          </h2>
          <span className="text-xs font-mono text-slate-400">
            {draftItems.length} item{draftItems.length === 1 ? "" : "s"} listed (
            {draftItems.reduce((sum, i) => sum + i.requested_qty, 0)} total pcs)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1.5">Store Location *</label>
            <select
              value={selectedStore}
              onChange={(e) => {
                setSelectedStore(e.target.value);
                setSelectedProduct(null);
                setDraftItems([]);
              }}
              className="w-full bg-slate-950 border border-slate-700 text-xs px-3 py-2.5 rounded-xl text-white font-bold cursor-pointer focus:outline-none focus:border-indigo-500"
            >
              {STORES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1.5">Requested By</label>
            <input
              type="text"
              placeholder="Staff name (optional)"
              value={requestedBy}
              onChange={(e) => setRequestedBy(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 text-xs px-3 py-2.5 rounded-xl text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1.5">Notes</label>
            <input
              type="text"
              placeholder="e.g. Weekend promo restock"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 text-xs px-3 py-2.5 rounded-xl text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {/* PRODUCT PICKER */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-7 relative">
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                Search Product in {selectedStore}
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Type style code, SKU, or description..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSelectedProduct(null);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 text-xs pl-9 pr-3 py-2.5 rounded-xl text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">Qty Needed</label>
              <input
                type="number"
                min={1}
                value={itemQty}
                onChange={(e) => setItemQty(Number(e.target.value))}
                className="w-full bg-slate-900 border border-slate-700 text-xs px-3 py-2.5 rounded-xl text-white font-mono font-bold focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="button"
                disabled={!selectedProduct || itemQty <= 0}
                onClick={handleAddDraftItem}
                className="w-full flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-3 py-2.5 rounded-xl text-xs transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Item</span>
              </button>
            </div>
          </div>

          {!selectedProduct && searchQuery.trim().length > 0 && (
            <div className="max-h-44 overflow-y-auto border border-slate-800 rounded-xl bg-slate-950 divide-y divide-slate-900">
              {matchingProducts.length === 0 ? (
                <p className="p-3 text-xs text-slate-500 italic">No matching products found in {selectedStore}.</p>
              ) : (
                matchingProducts.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedProduct(p);
                      setSearchQuery(`${p.style_code} — ${p.description}`);
                    }}
                    className="p-2.5 hover:bg-slate-900 cursor-pointer flex items-center justify-between text-xs font-mono"
                  >
                    <div>
                      <span className="text-emerald-400 font-bold">{p.style_code}</span>
                      <span className="text-slate-300 font-sans ml-2">{p.description}</span>
                      {p.sku && <span className="text-blue-400 ml-2">({p.sku})</span>}
                    </div>
                    <span
                      className={`font-bold ${
                        p.current_stock <= 0
                          ? "text-rose-400"
                          : p.current_stock <= 5
                          ? "text-amber-400"
                          : "text-indigo-300"
                      }`}
                    >
                      Avail: {p.current_stock}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {selectedProduct && (
            <div className="text-xs font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 rounded-lg flex items-center justify-between">
              <span>
                Selected: <strong>{selectedProduct.style_code}</strong> ({selectedProduct.description})
              </span>
              <span>Current Stock: {selectedProduct.current_stock} pcs</span>
            </div>
          )}
        </div>

        {/* DRAFT ITEMS TABLE */}
        {draftItems.length > 0 && (
          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Style Code</th>
                  <th className="px-4 py-2.5">SKU</th>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="px-4 py-2.5 text-right">Current Stock</th>
                  <th className="px-4 py-2.5 text-right">Qty Needed</th>
                  <th className="px-4 py-2.5 text-center">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {draftItems.map((item, idx) => (
                  <tr key={idx} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 text-emerald-400 font-bold">{item.style_code}</td>
                    <td className="px-4 py-2.5 text-blue-400">{item.sku}</td>
                    <td className="px-4 py-2.5 text-slate-200 font-sans">{item.description}</td>
                    <td className="px-4 py-2.5 text-right text-slate-400">{item.current_stock}</td>
                    <td className="px-4 py-2.5 text-right">
                      <input
                        type="number"
                        min={1}
                        value={item.requested_qty}
                        onChange={(e) => handleUpdateDraftQty(idx, Number(e.target.value))}
                        className="w-20 bg-slate-950 border border-slate-700 px-2 py-1 rounded text-right text-white font-bold"
                      />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveDraftItem(idx)}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4 mx-auto" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || draftItems.length === 0}
            className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-black rounded-xl text-xs transition cursor-pointer"
          >
            {submitting ? "Submitting..." : `Submit Replenishment Request (${draftItems.length})`}
          </button>
        </div>
      </form>

      {/* REQUESTS QUEUE */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-bold text-white uppercase tracking-wide">Replenishment Requests</h2>

            {pendingInView.length > 0 && (
              <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded-lg">
                <input
                  type="checkbox"
                  checked={allPendingSelected}
                  onChange={toggleSelectAllPending}
                  className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0"
                />
                <span>Select All Pending ({pendingInView.length})</span>
              </label>
            )}

            {selectedIds.length > 0 && (
              <button
                type="button"
                disabled={bulkCompleting}
                onClick={handleBulkCompleteSelected}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-black px-3 py-1.5 rounded-lg text-xs cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>
                  {bulkCompleting
                    ? "Completing..."
                    : `Mark Selected as Completed (${selectedIds.length})`}
                </span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={filterStore}
              onChange={(e) => setFilterStore(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-xs px-3 py-2 rounded-xl text-white font-bold cursor-pointer"
            >
              <option value="All Stores">All Stores</option>
              {STORES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            {(["ALL", "PENDING", "COMPLETED"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setFilterStatus(status)}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                  filterStatus === status
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-950 text-slate-400 border border-slate-800 hover:bg-slate-800"
                }`}
              >
                {status === "ALL" ? "All" : status === "PENDING" ? "Pending" : "Completed"}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-slate-500">
            <Loader2 className="w-7 h-7 animate-spin mx-auto text-indigo-500 mb-2" />
            Loading requests...
          </div>
        ) : filteredRequests.length === 0 ? (
          <p className="p-10 text-center text-slate-500 italic text-xs">No replenishment requests found.</p>
        ) : (
          <div className="space-y-4">
            {filteredRequests.map((req) => {
              const totalPcs = (req.replenishment_request_items || []).reduce(
                (sum, i) => sum + Number(i.requested_qty || 0),
                0
              );
              const trackingId = formatTrackingId(req.tracking_no);
              const isSelected = selectedIds.includes(req.id);

              return (
                <div
                  key={req.id}
                  className={`bg-slate-950/70 border rounded-xl p-4 space-y-3 transition ${
                    isSelected ? "border-emerald-500/60" : "border-slate-800"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {req.status === "PENDING" && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(req.id)}
                          className="mt-1 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0 cursor-pointer"
                        />
                      )}

                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 px-2 py-0.5 rounded">
                            {trackingId}
                          </span>
                          <span className="font-bold text-white text-sm">{req.store}</span>
                          {req.status === "PENDING" ? (
                            <span className="inline-flex items-center gap-1 bg-amber-500/10 text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded-full text-[10px] font-bold">
                              <Clock className="w-3 h-3" /> Pending
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3" /> Completed
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 font-mono">
                          {new Date(req.created_at).toLocaleString("en-PH")} •{" "}
                          {req.replenishment_request_items?.length || 0} items ({totalPcs} pcs)
                          {req.requested_by ? ` • By: ${req.requested_by}` : ""}
                          {req.notes ? ` • "${req.notes}"` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleExportPDF(req)}
                        className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Export PDF</span>
                      </button>

                      {req.status === "PENDING" && (
                        <button
                          type="button"
                          disabled={processingId === req.id || bulkCompleting}
                          onClick={() => handleMarkDelivered(req)}
                          className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-black px-3 py-1.5 rounded-lg text-[11px] cursor-pointer"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          <span>{processingId === req.id ? "Updating..." : "Mark as Delivered"}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-800/80 rounded-lg">
                    <table className="w-full text-left text-xs font-mono">
                      <thead className="bg-slate-900 text-slate-400 uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2">Style Code</th>
                          <th className="px-3 py-2">SKU</th>
                          <th className="px-3 py-2">Description</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {(req.replenishment_request_items || []).map((line) => (
                          <tr key={line.id}>
                            <td className="px-3 py-2 text-emerald-400 font-bold">{line.style_code}</td>
                            <td className="px-3 py-2 text-blue-400">{line.sku || "-"}</td>
                            <td className="px-3 py-2 text-slate-300 font-sans">{line.description || "-"}</td>
                            <td className="px-3 py-2 text-right font-bold text-white">{line.requested_qty}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}