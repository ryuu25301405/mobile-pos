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
}

interface DraftLineItem {
  style_code: string;
  sku: string;
  description: string;
  size: string;
  color: string;
  price_status: string;
  current_stock: number;
  requested_qty: number;
}

const formatTrackingId = (trackingNo: number | null | undefined) => {
  if (!trackingNo) return "RPL-0000";
  return `RPL-${String(trackingNo).padStart(4, "0")}`;
};

export default function ReplenishmentFormPage() {
  const [inventory, setInventory] = useState<StoreInventoryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const [selectedStore, setSelectedStore] = useState<string>(STORES[2]);
  const [requestedBy, setRequestedBy] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedProduct, setSelectedProduct] = useState<StoreInventoryItem | null>(null);
  const [itemSize, setItemSize] = useState<string>("");
  const [itemColor, setItemColor] = useState<string>("");
  const [itemPriceStatus, setItemPriceStatus] = useState<string>("Regular Price");
  const [itemQty, setItemQty] = useState<number>(10);
  const [draftItems, setDraftItems] = useState<DraftLineItem[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [lastSubmittedId, setLastSubmittedId] = useState<string | null>(null);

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

      // Temporary lookup helpers only — actual style_code and sku values stay untouched with leading zeros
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
  }, [fetchInventory]);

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

  const handleSelectProduct = (p: StoreInventoryItem) => {
    setSelectedProduct(p);
    setSearchQuery(`${p.style_code} — ${p.style_name || p.description}`);
    setItemSize(p.size && p.size !== "-" ? p.size : "");
    setItemColor(p.color && p.color !== "-" ? p.color : "");
    setItemPriceStatus("Regular Price");
  };

  const handleAddDraftItem = () => {
    if (!selectedProduct || itemQty <= 0) return;

    const cleanSize = itemSize.trim();
    const cleanColor = itemColor.trim();
    const cleanPriceStatus = itemPriceStatus || "Regular Price";

    setDraftItems((prev) => {
      const existingIdx = prev.findIndex(
        (d) =>
          d.style_code.toLowerCase() === selectedProduct.style_code.toLowerCase() &&
          d.size.toLowerCase() === cleanSize.toLowerCase() &&
          d.color.toLowerCase() === cleanColor.toLowerCase() &&
          d.price_status === cleanPriceStatus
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
          description: selectedProduct.style_name || selectedProduct.description || selectedProduct.style_code,
          size: cleanSize,
          color: cleanColor,
          price_status: cleanPriceStatus,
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
    setItemQty(10);
  };

  const handleUpdateDraftField = (
    index: number,
    field: "size" | "color" | "price_status" | "requested_qty",
    value: string | number
  ) => {
    if (field === "requested_qty" && Number(value) <= 0) return;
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
        requested_qty: item.requested_qty,
      }));

      const { error: linesErr } = await supabase
        .from("replenishment_request_items")
        .insert(linePayloads);

      if (linesErr) throw linesErr;

      setLastSubmittedId(formatTrackingId(reqHeader.tracking_no));
      setDraftItems([]);
      setRequestedBy("");
      setNotes("");
    } catch (err: any) {
      console.error("Failed to submit replenishment request:", err);
      alert(err?.message || "Failed to submit replenishment request.");
    } finally {
      setSubmitting(false);
    }
  };

  const totalDraftPcs = draftItems.reduce((sum, i) => sum + i.requested_qty, 0);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-6">
      <div className="max-w-2xl mx-auto space-y-4">
        {/* TOP BAR */}
        <header className="flex items-center justify-between gap-3 bg-slate-900/70 border border-slate-800/80 rounded-2xl px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-500/15 border border-indigo-500/30 rounded-xl text-indigo-400">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white leading-tight">Stock Replenishment</h1>
              <p className="text-[11px] text-slate-400">Submit a restock request for your store</p>
            </div>
          </div>

          <Link
            href="/inventory"
            className="flex items-center gap-1.5 bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700/80 font-semibold px-3 py-1.5 rounded-xl text-xs transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Inventory</span>
          </Link>
        </header>

        {/* SUCCESS BANNER */}
        {lastSubmittedId && (
          <div className="flex items-center justify-between gap-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 rounded-xl px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Request <strong className="font-mono">{lastSubmittedId}</strong> submitted for approval!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastSubmittedId(null)}
              className="text-emerald-400 hover:text-emerald-200 text-[11px] font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* FORM */}
        <form
          onSubmit={handleSubmitRequest}
          className="bg-slate-900/70 border border-slate-800/80 rounded-2xl p-5 space-y-4 shadow-xl"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Store *</label>
              <select
                value={selectedStore}
                onChange={(e) => {
                  setSelectedStore(e.target.value);
                  setSelectedProduct(null);
                  setDraftItems([]);
                }}
                className="w-full bg-slate-950 border border-slate-800 text-xs px-3 py-2.5 rounded-xl text-white font-semibold cursor-pointer focus:outline-none focus:border-indigo-500"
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

          {/* PRODUCT PICKER */}
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3 space-y-2.5">
            {loading ? (
              <div className="py-4 text-center text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-indigo-400" />
                Loading store products...
              </div>
            ) : (
              <>
                <div className="flex gap-2 items-end">
                  <div className="flex-1 min-w-0">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                      Add Product
                    </label>
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-500" />
                      <input
                        type="text"
                        placeholder="Style code, SKU, or product name..."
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
                  <div className="max-h-44 overflow-y-auto border border-slate-800 rounded-lg bg-slate-950 divide-y divide-slate-900">
                    {matchingProducts.length === 0 ? (
                      <p className="p-2.5 text-[11px] text-slate-500 italic">No match in {selectedStore}.</p>
                    ) : (
                      matchingProducts.map((p) => (
                        <div
                          key={p.id}
                          onClick={() => handleSelectProduct(p)}
                          className="px-2.5 py-2 hover:bg-slate-900 cursor-pointer flex items-center justify-between gap-2 text-[11px] font-mono"
                        >
                          <div className="truncate">
                            <span className="text-emerald-400 font-bold">{p.style_code}</span>
                            <span className="text-slate-300 font-sans ml-1.5">
                              {p.style_name || p.description}
                            </span>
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
                  <div className="space-y-2.5 pt-1">
                    <div className="text-[11px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2">
                      <span className="truncate">
                        <strong>{selectedProduct.style_code}</strong> •{" "}
                        {selectedProduct.style_name || selectedProduct.description}
                      </span>
                      <span className="shrink-0">Avail: {selectedProduct.current_stock}</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                          Size
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. 34B, M, L"
                          value={itemSize}
                          onChange={(e) => setItemSize(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 text-xs px-2.5 py-1.5 rounded-lg text-white font-mono focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                          Color
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Black, Beige"
                          value={itemColor}
                          onChange={(e) => setItemColor(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 text-xs px-2.5 py-1.5 rounded-lg text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                          Price Status
                        </label>
                        <select
                          value={itemPriceStatus}
                          onChange={(e) => setItemPriceStatus(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 text-xs px-2.5 py-1.5 rounded-lg text-white cursor-pointer focus:outline-none focus:border-indigo-500"
                        >
                          {PRICE_STATUS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* DRAFT ITEMS LIST */}
          <div className="border border-slate-800/80 rounded-xl overflow-hidden bg-slate-950/50">
            {draftItems.length === 0 ? (
              <div className="py-8 text-center text-[11px] text-slate-500 italic">
                Search &amp; add products above to build your request.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/60">
                {draftItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-slate-900/50 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div>
                        <div className="flex items-center gap-1.5 font-mono">
                          <span className="text-emerald-400 font-bold text-[11px]">{item.style_code}</span>
                          {item.sku !== "-" && (
                            <span className="text-blue-400 text-[10px]">({item.sku})</span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-300 truncate">{item.description}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          placeholder="Size"
                          value={item.size}
                          onChange={(e) => handleUpdateDraftField(idx, "size", e.target.value)}
                          className="w-16 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded text-[10px] text-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                        />
                        <input
                          type="text"
                          placeholder="Color"
                          value={item.color}
                          onChange={(e) => handleUpdateDraftField(idx, "color", e.target.value)}
                          className="w-24 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded text-[10px] text-slate-200 focus:outline-none focus:border-indigo-500"
                        />
                        <select
                          value={item.price_status}
                          onChange={(e) => handleUpdateDraftField(idx, "price_status", e.target.value)}
                          className="bg-slate-900 border border-slate-800 px-2 py-0.5 rounded text-[10px] text-slate-200 cursor-pointer focus:outline-none focus:border-indigo-500"
                        >
                          {PRICE_STATUS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={1}
                        value={item.requested_qty}
                        onChange={(e) =>
                          handleUpdateDraftField(idx, "requested_qty", Number(e.target.value))
                        }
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
            {submitting
              ? "Submitting..."
              : `Submit Request (${draftItems.length} item${draftItems.length === 1 ? "" : "s"})`}
          </button>
        </form>
      </div>
    </div>
  );
}