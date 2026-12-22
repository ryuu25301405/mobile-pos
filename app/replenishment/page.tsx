"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  Plus,
  Trash2,
  Search,
  Loader2,
  ArrowLeft,
  ClipboardList,
  Package,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronRight,
  Edit3,
  RefreshCw,
  X,
  History,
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

const PRICE_STATUS_OPTIONS = ["Regular Price", "Markdown"] as const;
const DRAFT_STORAGE_KEY = "replenishment_form_draft_v1";

interface StoreInventoryItem {
  id: string;
  store: string;
  style_code: string;
  sku: string | null;
  current_stock: number;
  style_name?: string;
  description?: string;
  size?: string;
  color?: string;
  price?: number;
}

interface DraftLineItem {
  style_code: string;
  sku: string;
  description: string;
  size: string;
  color: string;
  price_status: string;
  price: number;
  current_stock: number;
  requested_qty: number;
}

interface SavedDraft {
  editingRequestId: string | null;
  editingTrackingId: string | null;
  selectedStore: string;
  requestedBy: string;
  notes: string;
  draftItems: DraftLineItem[];
  savedAt: string;
}

interface RequestItem {
  id: string;
  request_id: string;
  style_code: string;
  sku: string | null;
  description: string | null;
  size: string | null;
  color: string | null;
  price_status?: string | null;
  price?: number | null;
  requested_qty: number;
}

interface ReplenishmentRequest {
  id: string;
  tracking_no: number | null;
  store: string;
  requested_by: string | null;
  notes: string | null;
  status: string;
  created_at: string;
  replenishment_request_items: RequestItem[];
}

const formatTrackingId = (trackingNo: number | null | undefined) => {
  if (!trackingNo) return "RPL-0000";
  return `RPL-${String(trackingNo).padStart(4, "0")}`;
};

const cleanNumericPrice = (val: any): number => {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  const num = parseFloat(String(val).replace(/[^\d.]/g, ""));
  return isNaN(num) ? 0 : num;
};

export default function ReplenishmentFormPage() {
  const [inventory, setInventory] = useState<StoreInventoryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Form States
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [editingTrackingId, setEditingTrackingId] = useState<string | null>(null);
  const [selectedStore, setSelectedStore] = useState<string>(STORES[2]);
  const [requestedBy, setRequestedBy] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedProduct, setSelectedProduct] = useState<StoreInventoryItem | null>(null);
  const [itemSize, setItemSize] = useState<string>("");
  const [itemColor, setItemColor] = useState<string>("");
  const [itemPriceStatus, setItemPriceStatus] = useState<string>("Regular Price");
  const [itemPrice, setItemPrice] = useState<string>("");
  const [itemQty, setItemQty] = useState<number>(10);
  const [draftItems, setDraftItems] = useState<DraftLineItem[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [lastSubmittedMsg, setLastSubmittedMsg] = useState<string | null>(null);

  // Draft Recovery States
  const [recoverableDraft, setRecoverableDraft] = useState<SavedDraft | null>(null);
  const [draftHydrated, setDraftHydrated] = useState<boolean>(false);

  // History States
  const [history, setHistory] = useState<ReplenishmentRequest[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyStoreFilter, setHistoryStoreFilter] = useState<string>("All Stores");
  const [historyStatusFilter, setHistoryStatusFilter] = useState<"ALL" | "PENDING" | "APPROVED">("ALL");
  const [expandedReqIds, setExpandedReqIds] = useState<Record<string, boolean>>({});

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const { data, error } = await supabase
        .from("replenishment_requests")
        .select("*, replenishment_request_items(*)")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setHistory((data as ReplenishmentRequest[]) || []);
    } catch (err) {
      console.error("Failed to load replenishment history:", err);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const fetchInventory = useCallback(async () => {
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

      const normKey = (val: any) => String(val ?? "").trim().toLowerCase();
      const stripZeros = (val: string) => val.replace(/^0+/, "") || val;

      const prodMap = new Map<string, any>();
      allProds.forEach((p) => {
        const sc = normKey(p.style_code);
        const sk = normKey(p.sku);
        if (sc) {
          prodMap.set(sc, p);
          prodMap.set(stripZeros(sc), p);
        }
        if (sk) {
          prodMap.set(sk, p);
          prodMap.set(stripZeros(sk), p);
        }
      });

      const enrichedInv: StoreInventoryItem[] = allInv.map((row) => {
        const codeKey = normKey(row.style_code);
        const skuKey = normKey(row.sku);
        const matched =
          prodMap.get(codeKey) ||
          prodMap.get(stripZeros(codeKey)) ||
          prodMap.get(skuKey) ||
          prodMap.get(stripZeros(skuKey)) ||
          {};

        const resolvedName =
          row.style_name ||
          matched.style_name ||
          matched.description ||
          row.style_code;

        const resolvedDesc =
          row.description ||
          matched.description ||
          matched.style_name ||
          row.style_code;

        const resolvedPrice =
          cleanNumericPrice(row.price) ||
          cleanNumericPrice(
            matched.price || matched.unit_price || matched.srp || matched.amount
          ) ||
          0;

        return {
          id: String(row.id),
          store: String(row.store || "").trim(),
          style_code: String(row.style_code || "").trim(),
          sku: row.sku ? String(row.sku).trim() : null,
          current_stock: Number(row.current_stock) || 0,
          style_name: resolvedName,
          description: resolvedDesc,
          size: row.size || matched.size || "",
          color: row.color || matched.color || "",
          price: resolvedPrice,
        };
      });

      setInventory(enrichedInv);
    } catch (err) {
      console.error("Failed to load inventory:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInventory();
    fetchHistory();
  }, [fetchInventory, fetchHistory]);

  // 1. Check localStorage for an interrupted draft on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedDraft;
        const hasContent =
          (parsed.draftItems && parsed.draftItems.length > 0) ||
          !!parsed.requestedBy?.trim() ||
          !!parsed.notes?.trim() ||
          !!parsed.editingRequestId;
        if (hasContent) {
          setRecoverableDraft(parsed);
        } else {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        }
      }
    } catch {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } finally {
      setDraftHydrated(true);
    }
  }, []);

  // 2. Auto-save draft whenever form data changes
  useEffect(() => {
    if (!draftHydrated || recoverableDraft) return;
    const hasContent =
      draftItems.length > 0 ||
      requestedBy.trim().length > 0 ||
      notes.trim().length > 0 ||
      !!editingRequestId;

    if (!hasContent) {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      return;
    }

    const payload: SavedDraft = {
      editingRequestId,
      editingTrackingId,
      selectedStore,
      requestedBy,
      notes,
      draftItems,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
  }, [
    draftHydrated,
    recoverableDraft,
    editingRequestId,
    editingTrackingId,
    selectedStore,
    requestedBy,
    notes,
    draftItems,
  ]);

  // 3. Warn before accidental tab close/refresh when there are unsaved items
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (draftItems.length > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [draftItems.length]);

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
          (item.style_name && item.style_name.toLowerCase().includes(q)) ||
          (item.description && item.description.toLowerCase().includes(q))
        );
      })
      .slice(0, 25);
  }, [inventory, selectedStore, searchQuery]);

  const filteredHistory = useMemo(() => {
    return history.filter((req) => {
      if (historyStoreFilter !== "All Stores" && req.store !== historyStoreFilter) return false;
      if (historyStatusFilter !== "ALL" && req.status !== historyStatusFilter) return false;
      return true;
    });
  }, [history, historyStoreFilter, historyStatusFilter]);

  const resetForm = () => {
    setEditingRequestId(null);
    setEditingTrackingId(null);
    setRequestedBy("");
    setNotes("");
    setSelectedProduct(null);
    setSearchQuery("");
    setItemSize("");
    setItemColor("");
    setItemPriceStatus("Regular Price");
    setItemPrice("");
    setItemQty(10);
    setDraftItems([]);
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    setRecoverableDraft(null);
  };

  const handleRestoreDraft = () => {
    if (!recoverableDraft) return;
    setEditingRequestId(recoverableDraft.editingRequestId || null);
    setEditingTrackingId(recoverableDraft.editingTrackingId || null);
    setSelectedStore(recoverableDraft.selectedStore || STORES[2]);
    setRequestedBy(recoverableDraft.requestedBy || "");
    setNotes(recoverableDraft.notes || "");
    setDraftItems(
      (recoverableDraft.draftItems || []).map((item) => ({
        ...item,
        price: cleanNumericPrice(item.price),
      }))
    );
    setRecoverableDraft(null);
  };

  const handleDiscardDraft = () => {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    setRecoverableDraft(null);
  };

  const handleEditRequest = (req: ReplenishmentRequest) => {
    if (req.status === "APPROVED") return;

    setRecoverableDraft(null);
    setEditingRequestId(req.id);
    setEditingTrackingId(formatTrackingId(req.tracking_no));
    setSelectedStore(req.store);
    setRequestedBy(req.requested_by || "");
    setNotes(req.notes || "");
    setSelectedProduct(null);
    setSearchQuery("");
    setItemPrice("");
    setDraftItems(
      (req.replenishment_request_items || []).map((item) => ({
        style_code: item.style_code,
        sku: item.sku || "-",
        description: item.description || item.style_code,
        size: item.size || "",
        color: item.color || "",
        price_status: item.price_status || "Regular Price",
        price: cleanNumericPrice(item.price),
        current_stock: 0,
        requested_qty: Number(item.requested_qty) || 1,
      }))
    );

    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectProduct = (p: StoreInventoryItem) => {
    setSelectedProduct(p);
    setSearchQuery(`${p.style_code} — ${p.style_name || p.description}`);
    setItemSize(p.size && p.size !== "-" ? p.size : "");
    setItemColor(p.color && p.color !== "-" ? p.color : "");
    setItemPriceStatus("Regular Price");
    setItemPrice(p.price && p.price > 0 ? String(p.price) : "");
  };

  const handleAddDraftItem = () => {
    if (!selectedProduct || itemQty <= 0) return;

    const cleanSize = itemSize.trim();
    const cleanColor = itemColor.trim();
    const cleanPriceStatus = itemPriceStatus || "Regular Price";
    const numericPrice =
      cleanNumericPrice(itemPrice) || cleanNumericPrice(selectedProduct.price);

    setDraftItems((prev) => {
      const existingIdx = prev.findIndex(
        (d) =>
          d.style_code.toLowerCase() === selectedProduct.style_code.toLowerCase() &&
          d.size.toLowerCase() === cleanSize.toLowerCase() &&
          d.color.toLowerCase() === cleanColor.toLowerCase() &&
          d.price_status === cleanPriceStatus &&
          Number(d.price) === numericPrice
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
          description:
            selectedProduct.style_name ||
            selectedProduct.description ||
            selectedProduct.style_code,
          size: cleanSize,
          color: cleanColor,
          price_status: cleanPriceStatus,
          price: numericPrice,
          current_stock: selectedProduct.current_stock,
          requested_qty: itemQty,
        },
      ];
    });

    setSelectedProduct(null);
    setSearchQuery("");
    setItemSize("");
    setItemColor("");
    setItemPriceStatus("Regular Price");
    setItemPrice("");
    setItemQty(10);
  };

  const handleUpdateDraftField = (
    index: number,
    field: "size" | "color" | "price_status" | "requested_qty" | "price",
    value: string | number
  ) => {
    if (field === "requested_qty" && Number(value) <= 0) return;
    if (field === "price" && Number(value) < 0) return;
    setDraftItems((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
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
      if (editingRequestId) {
        const { error: headerErr } = await supabase
          .from("replenishment_requests")
          .update({
            store: selectedStore,
            requested_by: requestedBy.trim() || null,
            notes: notes.trim() || null,
          })
          .eq("id", editingRequestId);

        if (headerErr) throw headerErr;

        const { error: delErr } = await supabase
          .from("replenishment_request_items")
          .delete()
          .eq("request_id", editingRequestId);

        if (delErr) throw delErr;

        const linePayloads = draftItems.map((item) => ({
          request_id: editingRequestId,
          style_code: item.style_code,
          sku: item.sku !== "-" ? item.sku : null,
          description: item.description,
          size: item.size || null,
          color: item.color || null,
          price_status: item.price_status || "Regular Price",
          price: Number(item.price) || 0,
          requested_qty: item.requested_qty,
        }));

        const { error: insErr } = await supabase
          .from("replenishment_request_items")
          .insert(linePayloads);

        if (insErr) throw insErr;

        setLastSubmittedMsg(`Request ${editingTrackingId} updated.`);
        resetForm();
        await fetchHistory();
      } else {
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
          size: item.size || null,
          color: item.color || null,
          price_status: item.price_status || "Regular Price",
          price: Number(item.price) || 0,
          requested_qty: item.requested_qty,
        }));

        const { error: linesErr } = await supabase
          .from("replenishment_request_items")
          .insert(linePayloads);

        if (linesErr) throw linesErr;

        setLastSubmittedMsg(
          `Request ${formatTrackingId(reqHeader.tracking_no)} submitted.`
        );
        resetForm();
        await fetchHistory();
      }
    } catch (err: any) {
      console.error("Failed to save replenishment request:", err);
      alert(err?.message || "Failed to save replenishment request.");
    } finally {
      setSubmitting(false);
    }
  };

  const totalDraftPcs = draftItems.reduce((sum, i) => sum + i.requested_qty, 0);
  const totalDraftAmount = draftItems.reduce(
    (sum, i) => sum + (Number(i.price) || 0) * i.requested_qty,
    0
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-3 sm:px-5 py-4">
      <div className="max-w-6xl mx-auto space-y-3.5">
        {/* COMPACT HEADER */}
        <header className="flex items-center justify-between gap-3 bg-slate-900/60 backdrop-blur-sm border border-slate-800/80 rounded-xl px-3.5 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-indigo-500/15 border border-indigo-500/30 rounded-lg text-indigo-400">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-white leading-tight tracking-tight">
                Stock Replenishment
              </h1>
              <p className="text-[10px] text-slate-400 leading-tight">
                Create or update store restock requests
              </p>
            </div>
          </div>

          <Link
            href="/inventory"
            className="flex items-center gap-1 bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700/70 font-semibold px-2.5 py-1.5 rounded-lg text-[11px] transition"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>Inventory</span>
          </Link>
        </header>

        {/* SUCCESS TOAST */}
        {lastSubmittedMsg && (
          <div className="flex items-center justify-between gap-2 bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 rounded-lg px-3 py-2 text-[11px]">
            <div className="flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{lastSubmittedMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setLastSubmittedMsg(null)}
              className="text-emerald-400 hover:text-emerald-200 text-[10px] font-bold cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* RECOVERABLE DRAFT BANNER */}
        {recoverableDraft && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-lg px-3 py-2 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">
                Unsaved draft found
                {recoverableDraft.editingTrackingId
                  ? ` (${recoverableDraft.editingTrackingId})`
                  : ""}{" "}
                — <strong>{recoverableDraft.draftItems.length} item(s)</strong> for{" "}
                <strong>{recoverableDraft.selectedStore}</strong>
                <span className="text-amber-300/70 ml-1">
                  (
                  {new Date(recoverableDraft.savedAt).toLocaleTimeString("en-PH", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  )
                </span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleRestoreDraft}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-2.5 py-1 rounded text-[10px] transition cursor-pointer"
              >
                Restore Draft
              </button>
              <button
                type="button"
                onClick={handleDiscardDraft}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold px-2 py-1 rounded text-[10px] transition cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* 2-COLUMN COMPACT GRID */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          {/* LEFT: REQUEST FORM */}
          <form
            onSubmit={handleSubmitRequest}
            className={`lg:col-span-5 bg-slate-900/60 backdrop-blur-sm border rounded-xl p-3.5 space-y-3 shadow-lg transition ${
              editingRequestId
                ? "border-amber-500/50 ring-1 ring-amber-500/20"
                : "border-slate-800/80"
            }`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Package
                  className={`w-3.5 h-3.5 shrink-0 ${
                    editingRequestId ? "text-amber-400" : "text-indigo-400"
                  }`}
                />
                <h2 className="text-[11px] font-bold text-white uppercase tracking-wider truncate">
                  {editingRequestId ? `Edit ${editingTrackingId}` : "New Request"}
                </h2>
                {editingRequestId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-300 hover:text-white bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded cursor-pointer ml-1 shrink-0"
                  >
                    <X className="w-2.5 h-2.5" />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                {draftItems.length} item{draftItems.length === 1 ? "" : "s"} •{" "}
                <span className="text-indigo-300 font-bold">{totalDraftPcs} pcs</span>
                {totalDraftAmount > 0 && (
                  <>
                    {" "}•{" "}
                    <span className="text-emerald-400 font-bold">
                      ₱
                      {totalDraftAmount.toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </>
                )}
              </span>
            </div>

            {/* META FIELDS */}
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Store *
                </label>
                <select
                  value={selectedStore}
                  onChange={(e) => {
                    setSelectedStore(e.target.value);
                    setSelectedProduct(null);
                    if (!editingRequestId) setDraftItems([]);
                  }}
                  disabled={!!editingRequestId}
                  className="w-full bg-slate-950/80 border border-slate-800 text-[11px] px-2.5 py-1.5 rounded-lg text-white font-semibold cursor-pointer focus:outline-none focus:border-indigo-500 disabled:opacity-60"
                >
                  {STORES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Requested By
                </label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={requestedBy}
                  onChange={(e) => setRequestedBy(e.target.value)}
                  className="w-full bg-slate-950/80 border border-slate-800 text-[11px] px-2.5 py-1.5 rounded-lg text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. Weekend"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-slate-950/80 border border-slate-800 text-[11px] px-2.5 py-1.5 rounded-lg text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* PRODUCT PICKER */}
            <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-2.5 space-y-2">
              {loading ? (
                <div className="py-3 text-center text-[11px] text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin inline mr-1.5 text-indigo-400" />
                  Loading products...
                </div>
              ) : (
                <>
                  <div className="flex gap-1.5 items-end">
                    <div className="flex-1 min-w-0">
                      <label className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                        Add Product
                      </label>
                      <div className="relative">
                        <Search className="absolute left-2 top-2 w-3 h-3 text-slate-500" />
                        <input
                          type="text"
                          placeholder="Code, SKU, or name..."
                          value={searchQuery}
                          onChange={(e) => {
                            setSearchQuery(e.target.value);
                            setSelectedProduct(null);
                          }}
                          className="w-full bg-slate-900 border border-slate-800 text-[11px] pl-7 pr-2 py-1.5 rounded-md text-white font-mono focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    <div className="w-14">
                      <label className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                        Qty
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={itemQty}
                        onChange={(e) => setItemQty(Number(e.target.value))}
                        className="w-full bg-slate-900 border border-slate-800 text-[11px] px-1.5 py-1.5 rounded-md text-white font-mono font-bold text-center focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={!selectedProduct || itemQty <= 0}
                      onClick={handleAddDraftItem}
                      className="flex items-center justify-center gap-0.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-2.5 py-1.5 rounded-md text-[11px] transition cursor-pointer shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </button>
                  </div>

                  {!selectedProduct && searchQuery.trim().length > 0 && (
                    <div className="max-h-36 overflow-y-auto border border-slate-800 rounded-md bg-slate-950 divide-y divide-slate-900">
                      {matchingProducts.length === 0 ? (
                        <p className="p-2 text-[10px] text-slate-500 italic">
                          No match in {selectedStore}.
                        </p>
                      ) : (
                        matchingProducts.map((p) => (
                          <div
                            key={p.id}
                            onClick={() => handleSelectProduct(p)}
                            className="px-2 py-1.5 hover:bg-slate-900 cursor-pointer flex items-center justify-between gap-2 text-[10px] font-mono"
                          >
                            <div className="truncate">
                              <span className="text-emerald-400 font-bold">{p.style_code}</span>
                              <span className="text-slate-300 font-sans ml-1.5">
                                {p.style_name || p.description}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-slate-400">
                                {p.price && p.price > 0 ? `₱${p.price.toFixed(2)}` : "-"}
                              </span>
                              <span
                                className={`font-bold ${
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
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {selectedProduct && (
                    <div className="space-y-1.5 pt-0.5">
                      <div className="text-[10px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-2 py-1 rounded-md flex items-center justify-between gap-2">
                        <span className="truncate">
                          <strong>{selectedProduct.style_code}</strong> •{" "}
                          {selectedProduct.style_name || selectedProduct.description}
                        </span>
                        <span className="shrink-0">
                          ₱{(cleanNumericPrice(itemPrice) || selectedProduct.price || 0).toFixed(2)}{" "}
                          • Avail: {selectedProduct.current_stock}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        <input
                          type="text"
                          placeholder="Size"
                          value={itemSize}
                          onChange={(e) => setItemSize(e.target.value)}
                          className="bg-slate-900 border border-slate-800 text-[10px] px-2 py-1 rounded-md text-white font-mono focus:outline-none focus:border-indigo-500"
                        />
                        <input
                          type="text"
                          placeholder="Color"
                          value={itemColor}
                          onChange={(e) => setItemColor(e.target.value)}
                          className="bg-slate-900 border border-slate-800 text-[10px] px-2 py-1 rounded-md text-white focus:outline-none focus:border-indigo-500"
                        />
                        <select
                          value={itemPriceStatus}
                          onChange={(e) => setItemPriceStatus(e.target.value)}
                          className="bg-slate-900 border border-slate-800 text-[10px] px-1.5 py-1 rounded-md text-white cursor-pointer focus:outline-none focus:border-indigo-500"
                        >
                          {PRICE_STATUS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Price (₱)"
                          value={itemPrice}
                          onChange={(e) => setItemPrice(e.target.value)}
                          className="bg-slate-900 border border-slate-800 text-[10px] px-2 py-1 rounded-md text-emerald-300 font-mono focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* DRAFT ITEMS */}
            <div className="border border-slate-800/80 rounded-lg overflow-hidden bg-slate-950/40">
              {draftItems.length === 0 ? (
                <div className="py-5 text-center text-[10px] text-slate-500 italic">
                  Search &amp; add products above.
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/60">
                  {draftItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 hover:bg-slate-900/50"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-emerald-400 font-mono font-bold text-[10px] shrink-0">
                              {item.style_code}
                            </span>
                            <span className="text-[10px] text-slate-300 truncate">
                              {item.description}
                            </span>
                          </div>
                          {Number(item.price) > 0 && (
                            <span className="text-[9px] font-mono text-emerald-400/90 shrink-0">
                              ₱{(Number(item.price) * item.requested_qty).toFixed(2)}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <input
                            type="text"
                            placeholder="Size"
                            value={item.size}
                            onChange={(e) => handleUpdateDraftField(idx, "size", e.target.value)}
                            className="w-12 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded text-[9px] text-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                          />
                          <input
                            type="text"
                            placeholder="Color"
                            value={item.color}
                            onChange={(e) => handleUpdateDraftField(idx, "color", e.target.value)}
                            className="w-16 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded text-[9px] text-slate-200 focus:outline-none focus:border-indigo-500"
                          />
                          <select
                            value={item.price_status}
                            onChange={(e) =>
                              handleUpdateDraftField(idx, "price_status", e.target.value)
                            }
                            className="bg-slate-900 border border-slate-800 px-1 py-0.5 rounded text-[9px] text-slate-200 cursor-pointer focus:outline-none focus:border-indigo-500"
                          >
                            {PRICE_STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="₱"
                            value={item.price || ""}
                            onChange={(e) =>
                              handleUpdateDraftField(
                                idx,
                                "price",
                                e.target.value === "" ? 0 : Number(e.target.value)
                              )
                            }
                            className="w-16 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded text-[9px] text-emerald-300 font-mono focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          min={1}
                          value={item.requested_qty}
                          onChange={(e) =>
                            handleUpdateDraftField(idx, "requested_qty", Number(e.target.value))
                          }
                          className="w-12 bg-slate-900 border border-slate-700 px-1 py-0.5 rounded text-center text-white font-mono text-[11px] font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveDraftItem(idx)}
                          className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer transition"
                          title="Remove"
                        >
                          <Trash2 className="w-3 h-3" />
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
              className={`w-full py-2 disabled:opacity-40 font-bold rounded-lg text-[11px] tracking-wide transition cursor-pointer shadow-md ${
                editingRequestId
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                  : "bg-emerald-600 hover:bg-emerald-500 text-slate-950"
              }`}
            >
              {submitting
                ? "Saving..."
                : editingRequestId
                ? `Save Changes (${draftItems.length})`
                : `Submit Request (${draftItems.length} item${draftItems.length === 1 ? "" : "s"})`}
            </button>
          </form>

          {/* RIGHT: COMPACT REQUEST HISTORY (NO APPROVAL BUTTON) */}
          <section className="lg:col-span-7 bg-slate-900/60 backdrop-blur-sm border border-slate-800/80 rounded-xl overflow-hidden shadow-lg">
            <div className="px-3.5 py-2.5 border-b border-slate-800/80 bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-indigo-400" />
                <h2 className="text-[11px] font-bold text-white uppercase tracking-wider">
                  Request History
                </h2>
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700/80">
                  {filteredHistory.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={historyStoreFilter}
                  onChange={(e) => setHistoryStoreFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 text-[10px] font-semibold text-slate-200 px-2 py-1 rounded-md focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="All Stores">All Stores</option>
                  {STORES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>

                <div className="flex items-center bg-slate-950 border border-slate-800 rounded-md p-0.5">
                  {(["ALL", "PENDING", "APPROVED"] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setHistoryStatusFilter(status)}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase transition cursor-pointer ${
                        historyStatusFilter === status
                          ? "bg-indigo-600 text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={fetchHistory}
                  className="bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 p-1 rounded-md transition cursor-pointer"
                  title="Refresh"
                >
                  <RefreshCw className={`w-3 h-3 ${historyLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            {historyLoading ? (
              <div className="p-8 text-center text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                <span>Loading history...</span>
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="p-8 text-center text-[11px] text-slate-500 italic">
                No replenishment requests found.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/60 max-h-[calc(100vh-150px)] overflow-y-auto">
                {filteredHistory.map((req) => {
                  const items = req.replenishment_request_items || [];
                  const totalPcs = items.reduce(
                    (sum, i) => sum + (Number(i.requested_qty) || 0),
                    0
                  );
                  const isExpanded = !!expandedReqIds[req.id];
                  const isApproved = req.status === "APPROVED";
                  const isBeingEdited = editingRequestId === req.id;

                  return (
                    <div
                      key={req.id}
                      className={`transition ${
                        isBeingEdited ? "bg-amber-500/10" : "hover:bg-slate-900/40"
                      }`}
                    >
                      <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedReqIds((prev) => ({
                              ...prev,
                              [req.id]: !prev[req.id],
                            }))
                          }
                          className="flex items-start gap-2 text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <span className="mt-0.5 text-slate-500 shrink-0">
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[9px] font-black text-sky-300 bg-sky-500/10 border border-sky-500/25 px-1.5 py-0.5 rounded">
                                {formatTrackingId(req.tracking_no)}
                              </span>
                              <span className="text-[11px] font-bold text-white truncate">
                                {req.store}
                              </span>
                              <span
                                className={`inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${
                                  isApproved
                                    ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/25"
                                    : "bg-amber-500/10 text-amber-300 border-amber-500/25"
                                }`}
                              >
                                {isApproved ? (
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                ) : (
                                  <Clock className="w-2.5 h-2.5" />
                                )}
                                {req.status}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-400 truncate">
                              {new Date(req.created_at).toLocaleDateString("en-PH")} •{" "}
                              {items.length} item{items.length === 1 ? "" : "s"} ({totalPcs} pcs)
                              {req.requested_by ? ` • ${req.requested_by}` : ""}
                              {req.notes ? ` • "${req.notes}"` : ""}
                            </p>
                          </div>
                        </button>

                        {!isApproved && (
                          <button
                            type="button"
                            onClick={() => handleEditRequest(req)}
                            className="inline-flex items-center gap-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 px-2 py-1 rounded-md text-[10px] font-bold transition cursor-pointer shrink-0"
                          >
                            <Edit3 className="w-2.5 h-2.5" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="px-3 pb-2.5 pl-8">
                          <div className="overflow-x-auto rounded-lg border border-slate-800/80 bg-slate-950/60">
                            <table className="w-full text-left border-collapse text-[10px]">
                              <thead>
                                <tr className="border-b border-slate-800 text-[9px] font-bold uppercase tracking-wider text-slate-500">
                                  <th className="py-1.5 px-2">Style / SKU</th>
                                  <th className="py-1.5 px-2">Product</th>
                                  <th className="py-1.5 px-2">Size / Color</th>
                                  <th className="py-1.5 px-2 text-right">Price</th>
                                  <th className="py-1.5 px-2 text-right">Qty</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/50">
                                {items.map((item) => (
                                  <tr key={item.id} className="hover:bg-slate-900/40">
                                    <td className="py-1.5 px-2 font-mono">
                                      <div className="text-emerald-400 font-bold">
                                        {item.style_code}
                                      </div>
                                      {item.sku && (
                                        <div className="text-[9px] text-blue-400">{item.sku}</div>
                                      )}
                                    </td>
                                    <td className="py-1.5 px-2 text-slate-200">
                                      <div>{item.description || item.style_code}</div>
                                      {item.price_status && (
                                        <span
                                          className={`inline-block mt-0.5 text-[8px] font-bold px-1 py-0.2 rounded border ${
                                            item.price_status.toLowerCase().includes("markdown")
                                              ? "bg-rose-500/10 text-rose-300 border-rose-500/25"
                                              : "bg-slate-800 text-slate-300 border-slate-700"
                                          }`}
                                        >
                                          {item.price_status}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-1.5 px-2 text-slate-300">
                                      {item.size || "-"} / {item.color || "-"}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-mono text-emerald-300">
                                      {item.price && Number(item.price) > 0
                                        ? `₱${Number(item.price).toFixed(2)}`
                                        : "-"}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-mono font-bold text-white">
                                      {item.requested_qty}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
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