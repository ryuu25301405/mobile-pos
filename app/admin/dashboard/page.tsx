'use client';

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { 
  ArrowLeft, 
  Search, 
  Edit3, 
  Trash2, 
  PlusCircle, 
  Save, 
  X, 
  AlertTriangle, 
  CheckCircle2, 
  Package, 
  SlidersHorizontal,
  Boxes,
  Store,
  Sparkles,
  History,
  ClipboardList,
  Clock,
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  FileText,
  CheckSquare
} from "lucide-react";

export const dynamic = 'force-dynamic';

const STORES = [
  "All Stores",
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

interface ProductItem {
  id: string;
  style_code: string;
  sku: string;
  style_name: string;
  description: string;
  color: string;
  category: string;
  department: string;
  size: string;
  price: number;
}

interface InventoryItem {
  id: string;
  store: string;
  style_code: string;
  sku: string | null;
  style_name: string;
  initial_stock: number;
  current_stock: number;
  total_sold?: number;
  pull_out?: number;
  safety_stock?: number;
}

interface StockHistoryItem {
  id: string;
  store: string;
  style_code: string;
  sku: string | null;
  style_name: string;
  old_stock: number;
  new_stock: number;
  changed_by: string;
  created_at: string;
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

export default function AdminDashboardPage() {
  const [activeTab, setActiveTab] = useState<"products" | "inventory" | "history" | "replenishment">("products");
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStore, setSelectedStore] = useState("All Stores");

  const [products, setProducts] = useState<ProductItem[]>([]);
  const [inventoryList, setInventoryList] = useState<InventoryItem[]>([]);
  const [stockHistoryList, setStockHistoryList] = useState<StockHistoryItem[]>([]);

  // Replenishment Queue States
  const [requests, setRequests] = useState<ReplenishmentRequest[]>([]);
  const [reqLoading, setReqLoading] = useState<boolean>(false);
  const [reqError, setReqError] = useState<string>("");
  const [reqStoreFilter, setReqStoreFilter] = useState<string>("All Stores");
  const [reqStatusFilter, setReqStatusFilter] = useState<"ALL" | "PENDING" | "APPROVED">("ALL");
  const [expandedReqIds, setExpandedReqIds] = useState<Record<string, boolean>>({});
  const [selectedReqIds, setSelectedReqIds] = useState<string[]>([]);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [bulkApproving, setBulkApproving] = useState<boolean>(false);

  // Pagination States
  const [currentProdPage, setCurrentProdPage] = useState<number>(1);
  const [prodItemsPerPage, setProdItemsPerPage] = useState<number>(10);
  const [currentInvPage, setCurrentInvPage] = useState<number>(1);
  const [invItemsPerPage, setInvItemsPerPage] = useState<number>(10);
  const [currentHistPage, setCurrentHistPage] = useState<number>(1);
  const [histItemsPerPage, setHistItemsPerPage] = useState<number>(10);

  // Notifications
  const [successMsg, setSuccessMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Create Product Modal State
  const [isCreatingProduct, setIsCreatingProduct] = useState(false);
  const [newProductForm, setNewProductForm] = useState({
    style_code: "",
    sku: "",
    style_name: "",
    description: "",
    category: "",
    department: "",
    color: "",
    size: "",
    price: "",
  });
  const [isCreatingLoading, setIsCreatingLoading] = useState(false);

  // Edit Product Modal State
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);

  // Edit Live Stock Modal State
  const [editingStockItem, setEditingStockItem] = useState<InventoryItem | null>(null);
  const [newStockValue, setNewStockValue] = useState<string>("");
  const [isUpdatingStock, setIsUpdatingStock] = useState<boolean>(false);
  const [stockModalError, setStockModalError] = useState<string>("");

  const fetchReplenishmentRequests = useCallback(async () => {
    setReqLoading(true);
    setReqError("");
    try {
      const { data, error } = await supabase
        .from("replenishment_requests")
        .select("*, replenishment_request_items(*)")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setRequests((data as ReplenishmentRequest[]) || []);
    } catch (err: any) {
      console.error("Failed to fetch replenishment requests:", err);
      setReqError(err?.message || "Failed to load replenishment requests.");
    } finally {
      setReqLoading(false);
    }
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch Products with deterministic ordering (id tie-breaker) so no rows are skipped across pages
      let allProducts: any[] = [];
      let page = 0;
      let fetchMoreProducts = true;
      const pageSize = 1000;

      while (fetchMoreProducts) {
        const { data: prodData, error: prodError } = await supabase
          .from("products")
          .select("*")
          .order("style_name", { ascending: true })
          .order("id", { ascending: true })
          .range(page * pageSize, (page + 1) * pageSize - 1);

        if (prodError) throw prodError;

        if (!prodData || prodData.length === 0) {
          fetchMoreProducts = false;
        } else {
          allProducts = [...allProducts, ...prodData];
          if (prodData.length < pageSize) {
            fetchMoreProducts = false;
          } else {
            page++;
          }
        }
      }
      setProducts(allProducts);

      const productMap = new Map<string, string>();
      allProducts.forEach((p) => {
        if (p.style_code) productMap.set(String(p.style_code).trim(), p.style_name);
        if (p.sku) productMap.set(String(p.sku).trim(), p.style_name);
      });

      // 2. Fetch Store Inventory with deterministic ordering (id tie-breaker)
      let allInventory: any[] = [];
      let invPage = 0;
      let fetchMoreInv = true;

      while (fetchMoreInv) {
        let invQuery = supabase
          .from("store_inventory")
          .select("*")
          .order("id", { ascending: true })
          .range(invPage * pageSize, (invPage + 1) * pageSize - 1);

        if (selectedStore !== "All Stores") {
          invQuery = invQuery.eq("store", selectedStore);
        }

        const { data: invData, error: invError } = await invQuery;
        if (invError) throw invError;

        if (!invData || invData.length === 0) {
          fetchMoreInv = false;
        } else {
          const mappedInv = invData.map((item: any) => {
            const resolvedName =
              item.style_name ||
              (item.style_code ? productMap.get(String(item.style_code).trim()) : undefined) ||
              (item.sku ? productMap.get(String(item.sku).trim()) : undefined) ||
              "Unassigned Item";

            return {
              ...item,
              current_stock: Number(item.current_stock) || 0,
              initial_stock: Number(item.initial_stock) || 0,
              style_name: resolvedName,
            };
          });

          allInventory = [...allInventory, ...mappedInv];
          if (invData.length < pageSize) {
            fetchMoreInv = false;
          } else {
            invPage++;
          }
        }
      }
      setInventoryList(allInventory);

      // 3. Fetch Stock History audit logs
      const { data: histData, error: histError } = await supabase
        .from("stock_history")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);

      if (!histError) {
        setStockHistoryList(histData || []);
      }

      // 4. Fetch Replenishment Requests
      await fetchReplenishmentRequests();
      setErrorMsg("");
    } catch (err: any) {
      console.error("Error fetching admin data:", err);
      setErrorMsg(err.message || "Failed to load dashboard records.");
    } finally {
      setLoading(false);
    }
  }, [selectedStore, fetchReplenishmentRequests]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    setCurrentProdPage(1);
    setCurrentInvPage(1);
    setCurrentHistPage(1);
  }, [searchQuery, selectedStore, activeTab, prodItemsPerPage, invItemsPerPage, histItemsPerPage]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => { if (p.category && p.category !== "-") set.add(p.category.trim()); });
    return Array.from(set).sort();
  }, [products]);

  const availableDepartments = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => { if (p.department && p.department !== "-") set.add(p.department.trim()); });
    return Array.from(set).sort();
  }, [products]);

  const availableColors = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => { if (p.color && p.color !== "-") set.add(p.color.trim()); });
    return Array.from(set).sort();
  }, [products]);

  const availableSizes = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => { if (p.size && p.size !== "-") set.add(p.size.trim()); });
    return Array.from(set).sort();
  }, [products]);

  const totalCatalogProducts = products.length;
  const totalStockUnits = useMemo(() => {
    return inventoryList.reduce((acc, curr) => acc + (Number(curr.current_stock) || 0), 0);
  }, [inventoryList]);

  // Build fast lookup sets for products available in the selected store
  const storeAvailableKeys = useMemo(() => {
    const skus = new Set<string>();
    const styleCodes = new Set<string>();
    if (selectedStore !== "All Stores") {
      inventoryList.forEach((inv) => {
        if (inv.sku) skus.add(String(inv.sku).trim().toLowerCase());
        if (inv.style_code) styleCodes.add(String(inv.style_code).trim().toLowerCase());
      });
    }
    return { skus, styleCodes };
  }, [inventoryList, selectedStore]);

  // Helper to resolve price (prefers saved request item price, falls back to products catalog)
  const resolveItemPrice = useCallback(
    (item: RequestItem): number => {
      if (item.price !== null && item.price !== undefined && Number(item.price) > 0) {
        return Number(item.price);
      }
      const matchedProd = products.find(
        (p) =>
          (item.style_code &&
            String(p.style_code || "").trim().toLowerCase() ===
              String(item.style_code).trim().toLowerCase()) ||
          (item.sku &&
            String(p.sku || "").trim().toLowerCase() ===
              String(item.sku).trim().toLowerCase())
      );
      return Number(matchedProd?.price) || 0;
    },
    [products]
  );

  // --- REPLENISHMENT HANDLERS ---
  const handleApproveRequest = async (req: ReplenishmentRequest) => {
    const trackingId = formatTrackingId(req.tracking_no);
    if (!confirm(`Mark ${trackingId} (${req.store}) as APPROVED?\n(Status update only — inventory stock will not be changed.)`)) {
      return;
    }

    setApprovingId(req.id);
    try {
      const { error } = await supabase
        .from("replenishment_requests")
        .update({ status: "APPROVED", completed_at: new Date().toISOString() })
        .eq("id", req.id);

      if (error) throw error;

      setRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, status: "APPROVED" } : r))
      );
      setSelectedReqIds((prev) => prev.filter((id) => id !== req.id));
      setSuccessMsg(`${trackingId} marked as APPROVED.`);
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (err: any) {
      alert(err?.message || "Failed to approve request.");
    } finally {
      setApprovingId(null);
    }
  };

  const handleBulkApprove = async () => {
    const targets = requests.filter((r) => selectedReqIds.includes(r.id) && r.status === "PENDING");
    if (targets.length === 0) return;
    if (!confirm(`Mark ${targets.length} selected request(s) as APPROVED?\n(Status update only — inventory stock will not be changed.)`)) {
      return;
    }

    setBulkApproving(true);
    try {
      const now = new Date().toISOString();
      for (const req of targets) {
        const { error } = await supabase
          .from("replenishment_requests")
          .update({ status: "APPROVED", completed_at: now })
          .eq("id", req.id);
        if (error) throw error;
      }
      setSelectedReqIds([]);
      await fetchReplenishmentRequests();
      setSuccessMsg(`${targets.length} request(s) marked as APPROVED.`);
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (err: any) {
      alert(err?.message || "One or more requests failed to update.");
    } finally {
      setBulkApproving(false);
    }
  };

  const handleExportPDF = (req: ReplenishmentRequest) => {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const items = req.replenishment_request_items || [];
    const totalPcs = items.reduce((sum, i) => sum + Number(i.requested_qty || 0), 0);
    const totalAmount = items.reduce(
      (sum, i) => sum + resolveItemPrice(i) * Number(i.requested_qty || 0),
      0
    );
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
      head: [[
        "#",
        "Style Code",
        "SKU",
        "Product Name",
        "Size",
        "Color",
        "Price",
        "Qty",
        "Warehouse Quantity",
        "Packing Quantity",
      ]],
      body: items.map((item, idx) => {
        const baseName = item.description || item.style_code;
        const priceTag = item.price_status ? ` [${item.price_status}]` : "";
        const unitPrice = resolveItemPrice(item);
        return [
          idx + 1,
          item.style_code,
          item.sku || "-",
          `${baseName}${priceTag}`,
          item.size || "-",
          item.color || "-",
          unitPrice > 0
            ? `PHP ${unitPrice.toLocaleString("en-PH", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}`
            : "-",
          item.requested_qty,
          "", // blank for manual write-in
          "", // blank for manual write-in
        ];
      }),
      foot: [[
        "",
        "",
        "",
        "",
        "",
        "TOTAL",
        totalAmount > 0
          ? `PHP ${totalAmount.toLocaleString("en-PH", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`
          : "-",
        totalPcs,
        "",
        "",
      ]],
      theme: "grid",
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: "bold" },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
      styles: { fontSize: 8.5, cellPadding: 3, minCellHeight: 9 },
      columnStyles: {
        0: { halign: "center", cellWidth: 10 },
        6: { halign: "right", cellWidth: 28 },
        7: { halign: "right", cellWidth: 16 },
        8: { halign: "center", cellWidth: 32 },
        9: { halign: "center", cellWidth: 32 },
      },
    });

    const finalY = (doc as any).lastAutoTable.finalY + 18;
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text("Prepared by: ________________________", 14, finalY);
    doc.text("Approved / Received by: ________________________", 140, finalY);

    const safeStore = req.store.replace(/\s+/g, "_");
    doc.save(`${trackingId}_${safeStore}_${req.created_at.slice(0, 10)}.pdf`);
  };

  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      if (reqStoreFilter !== "All Stores" && req.store !== reqStoreFilter) return false;
      if (reqStatusFilter !== "ALL" && req.status !== reqStatusFilter) return false;
      return true;
    });
  }, [requests, reqStoreFilter, reqStatusFilter]);

  const pendingInView = useMemo(
    () => filteredRequests.filter((r) => r.status === "PENDING"),
    [filteredRequests]
  );

  const allPendingSelected =
    pendingInView.length > 0 && pendingInView.every((r) => selectedReqIds.includes(r.id));

  const toggleSelectOneReq = (id: string) => {
    setSelectedReqIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllPendingReqs = () => {
    if (allPendingSelected) {
      setSelectedReqIds((prev) => prev.filter((id) => !pendingInView.some((r) => r.id === id)));
    } else {
      setSelectedReqIds((prev) => Array.from(new Set([...prev, ...pendingInView.map((r) => r.id)])));
    }
  };

  // --- PRODUCT CREATE HANDLER ---
  const handleCreateProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreatingLoading(true);
    setErrorMsg("");

    try {
      if (!newProductForm.style_code || !newProductForm.style_name || !newProductForm.sku || !newProductForm.price) {
        throw new Error("Please fill in all required fields (Style Code, Style Name, SKU, and Price).");
      }

      const { data, error } = await supabase.from("products").insert([
        {
          style_code: newProductForm.style_code.trim(),
          style_name: newProductForm.style_name.trim(),
          description: newProductForm.description.trim(),
          color: newProductForm.color.trim() || "-",
          category: newProductForm.category.trim() || "-",
          department: newProductForm.department.trim() || "-",
          size: newProductForm.size.trim() || "-",
          sku: newProductForm.sku.trim(),
          price: parseFloat(newProductForm.price) || 0,
          created_at: new Date().toISOString(),
        },
      ]).select();

      if (error) throw error;

      if (data && data.length > 0) {
        setProducts((prev) => [data[0], ...prev]);
      }

      setIsCreatingProduct(false);
      setNewProductForm({
        style_code: "",
        sku: "",
        style_name: "",
        description: "",
        category: "",
        department: "",
        color: "",
        size: "",
        price: "",
      });
      setSuccessMsg("Product successfully created and saved!");
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to create product.");
    } finally {
      setIsCreatingLoading(false);
    }
  };

  // --- PRODUCT CRUD HANDLERS ---
  const handleDeleteProduct = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete product "${name}"?`)) return;

    try {
      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) throw error;

      setProducts((prev) => prev.filter((p) => p.id !== id));
      setSuccessMsg("Product successfully deleted.");
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to delete product.");
      setTimeout(() => setErrorMsg(""), 3000);
    }
  };

  const handleSaveProductEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    try {
      const { error } = await supabase
        .from("products")
        .update({
          style_code: editingProduct.style_code.trim(),
          sku: editingProduct.sku.trim(),
          style_name: editingProduct.style_name.trim(),
          description: editingProduct.description.trim(),
          color: editingProduct.color.trim(),
          category: editingProduct.category.trim(),
          department: editingProduct.department.trim(),
          size: editingProduct.size.trim(),
          price: Number(editingProduct.price) || 0,
        })
        .eq("id", editingProduct.id);

      if (error) throw error;

      setProducts((prev) =>
        prev.map((p) => (p.id === editingProduct.id ? editingProduct : p))
      );
      setEditingProduct(null);
      setSuccessMsg("Product updated successfully!");
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to update product.");
      setTimeout(() => setErrorMsg(""), 3000);
    }
  };

  // --- LIVE INVENTORY STOCK UPDATE HANDLER ---
  const handleOpenStockEdit = (item: InventoryItem) => {
    setStockModalError("");
    setEditingStockItem(item);
    setNewStockValue(String(Number(item.current_stock) || 0));
  };

  const handleSaveStockEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStockItem || isUpdatingStock) return;

    const parsedStock = parseInt(newStockValue, 10);
    if (isNaN(parsedStock) || parsedStock < 0) {
      setStockModalError("Please enter a valid stock quantity (0 or greater).");
      return;
    }

    const oldStock = Number(editingStockItem.current_stock) || 0;
    const delta = parsedStock - oldStock;
    const timestamp = new Date().toISOString();

    setIsUpdatingStock(true);
    setStockModalError("");

    try {
      const { data: updatedRows, error: updateError } = await supabase
        .from("store_inventory")
        .update({ current_stock: parsedStock })
        .eq("id", editingStockItem.id)
        .select();

      if (updateError) throw updateError;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error("Update blocked or row not found. Check Supabase RLS UPDATE policy on store_inventory.");
      }

      const { data: histData, error: historyError } = await supabase
        .from("stock_history")
        .insert([
          {
            inventory_id: editingStockItem.id,
            store: editingStockItem.store,
            style_code: editingStockItem.style_code,
            sku: editingStockItem.sku || "-",
            style_name: editingStockItem.style_name || "Unassigned Item",
            old_stock: oldStock,
            new_stock: parsedStock,
            changed_by: "Admin",
            created_at: timestamp,
          },
        ])
        .select();

      if (!historyError && histData && histData.length > 0) {
        setStockHistoryList((prev) => [histData[0], ...prev]);
      }

      if (delta !== 0) {
        const matchedProd = products.find(
          (p) =>
            String(p.style_code || "").trim().toLowerCase() ===
              String(editingStockItem.style_code || "").trim().toLowerCase() ||
            (editingStockItem.sku &&
              String(p.sku || "").trim().toLowerCase() ===
                String(editingStockItem.sku).trim().toLowerCase())
        );

        const unitPrice = Number(matchedProd?.price) || 0;
        await supabase.from("scanned_logs").insert({
          store: editingStockItem.store,
          transaction_mode: "adjustment",
          style_code: editingStockItem.style_code,
          sku: editingStockItem.sku || matchedProd?.sku || "-",
          style_name: editingStockItem.style_name || matchedProd?.style_name || editingStockItem.style_code,
          description: matchedProd?.description || editingStockItem.style_name || editingStockItem.style_code,
          color: matchedProd?.color || "-",
          size: matchedProd?.size || "-",
          department: matchedProd?.department || "General",
          price: unitPrice,
          quantity: delta,
          revenue: unitPrice * delta,
          scanned_at: timestamp,
        });
      }

      setInventoryList((prev) =>
        prev.map((item) =>
          item.id === editingStockItem.id
            ? { ...item, current_stock: parsedStock }
            : item
        )
      );

      setEditingStockItem(null);
      setSuccessMsg(`Live stock updated (${oldStock} → ${parsedStock} pcs) & recorded in audit history log!`);
      setTimeout(() => setSuccessMsg(""), 3500);
    } catch (err: any) {
      setStockModalError(err.message || "Failed to update live inventory stock.");
    } finally {
      setIsUpdatingStock(false);
    }
  };

  // Filtered Products (supports store filter + trimmed search including description)
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedStore !== "All Stores") {
        const skuKey = String(p.sku || "").trim().toLowerCase();
        const styleKey = String(p.style_code || "").trim().toLowerCase();
        const inStore =
          (skuKey && storeAvailableKeys.skus.has(skuKey)) ||
          (styleKey && storeAvailableKeys.styleCodes.has(styleKey));
        if (!inStore) return false;
      }

      if (!q) return true;

      return (
        String(p.style_name || "").toLowerCase().includes(q) ||
        String(p.style_code || "").toLowerCase().includes(q) ||
        String(p.sku || "").toLowerCase().includes(q) ||
        String(p.description || "").toLowerCase().includes(q) ||
        String(p.category || "").toLowerCase().includes(q) ||
        String(p.department || "").toLowerCase().includes(q) ||
        String(p.color || "").toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, selectedStore, storeAvailableKeys]);

  const totalProdPages = Math.ceil(filteredProducts.length / prodItemsPerPage) || 1;
  const prodStartIndex = (currentProdPage - 1) * prodItemsPerPage;
  const prodEndIndex = Math.min(prodStartIndex + prodItemsPerPage, filteredProducts.length);
  const paginatedProducts = useMemo(
    () => filteredProducts.slice(prodStartIndex, prodEndIndex),
    [filteredProducts, prodStartIndex, prodEndIndex]
  );

  // Filtered Inventory
  const filteredInventory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return inventoryList;
    return inventoryList.filter(
      (i) =>
        String(i.style_name || "").toLowerCase().includes(q) ||
        String(i.style_code || "").toLowerCase().includes(q) ||
        String(i.sku || "").toLowerCase().includes(q) ||
        String(i.store || "").toLowerCase().includes(q)
    );
  }, [inventoryList, searchQuery]);

  const totalInvPages = Math.ceil(filteredInventory.length / invItemsPerPage) || 1;
  const invStartIndex = (currentInvPage - 1) * invItemsPerPage;
  const invEndIndex = Math.min(invStartIndex + invItemsPerPage, filteredInventory.length);
  const paginatedInventory = useMemo(
    () => filteredInventory.slice(invStartIndex, invEndIndex),
    [filteredInventory, invStartIndex, invEndIndex]
  );

  // Filtered History
  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return stockHistoryList;
    return stockHistoryList.filter(
      (h) =>
        String(h.style_name || "").toLowerCase().includes(q) ||
        String(h.style_code || "").toLowerCase().includes(q) ||
        String(h.sku || "").toLowerCase().includes(q) ||
        String(h.store || "").toLowerCase().includes(q) ||
        String(h.changed_by || "").toLowerCase().includes(q)
    );
  }, [stockHistoryList, searchQuery]);

  const totalHistPages = Math.ceil(filteredHistory.length / histItemsPerPage) || 1;
  const histStartIndex = (currentHistPage - 1) * histItemsPerPage;
  const histEndIndex = Math.min(histStartIndex + histItemsPerPage, filteredHistory.length);
  const paginatedHistory = useMemo(
    () => filteredHistory.slice(histStartIndex, histEndIndex),
    [filteredHistory, histStartIndex, histEndIndex]
  );

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-3 sm:p-6 max-w-[1600px] mx-auto antialiased space-y-5 sm:space-y-6 selection:bg-indigo-500 selection:text-white">
      {/* Executive Glass Header Bar */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-900/60 backdrop-blur-xl border-2 border-slate-800 p-4 sm:p-5 rounded-3xl shadow-2xl">
        <div className="flex items-center space-x-3 sm:space-x-4">
          <Link
            href="/inventory"
            className="bg-slate-950 hover:bg-slate-800 text-slate-300 p-2.5 sm:p-3 rounded-2xl border border-slate-700 transition cursor-pointer flex items-center justify-center shadow-inner group shrink-0"
            title="Back to Inventory"
          >
            <ArrowLeft className="h-4 w-4 group-hover:-translate-x-0.5 transition-transform" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-indigo-400 bg-indigo-500/10 border border-indigo-500/30 px-2.5 sm:px-3 py-0.5 rounded-full inline-flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-indigo-400" /> Administrative Hub
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500 font-mono font-medium">v2.5</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight mt-1">Product Catalog & Inventory Center</h1>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <Link
            href="/replenishment"
            className="bg-slate-950 hover:bg-slate-800 text-indigo-300 border border-indigo-500/40 font-bold px-4 py-2.5 rounded-2xl text-xs flex items-center justify-center space-x-2 transition"
          >
            <ClipboardList className="h-4 w-4 shrink-0" />
            <span>Replenishment Form</span>
          </Link>
          <button
            onClick={() => setIsCreatingProduct(true)}
            className="w-full sm:w-auto bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black px-4 sm:px-5 py-2.5 rounded-2xl text-xs flex items-center justify-center space-x-2 transition shadow-xl shadow-emerald-500/20 cursor-pointer active:scale-95"
          >
            <PlusCircle className="h-4 w-4 shrink-0" />
            <span>Create New Product</span>
          </button>
        </div>
      </header>

      {/* Notifications */}
      {successMsg && (
        <div className="bg-emerald-500/10 border-2 border-emerald-500/40 text-emerald-300 p-3.5 sm:p-4 rounded-2xl flex items-center space-x-3">
          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
          <p className="text-xs font-bold">{successMsg}</p>
        </div>
      )}
      {errorMsg && (
        <div className="bg-rose-500/10 border-2 border-rose-500/40 text-rose-300 p-3.5 sm:p-4 rounded-2xl flex items-center space-x-3">
          <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0" />
          <p className="text-xs font-bold">{errorMsg}</p>
        </div>
      )}

      {/* KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 border-2 border-slate-800 rounded-3xl p-4 sm:p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total Catalog Master Items</p>
              <p className="text-2xl sm:text-3xl font-black text-white mt-1 font-mono">{totalCatalogProducts.toLocaleString()} <span className="text-xs font-sans text-indigo-400 font-bold">styles</span></p>
            </div>
            <div className="p-2.5 sm:p-3 bg-indigo-500/10 border border-indigo-500/30 rounded-2xl text-indigo-400">
              <Package className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
          </div>
          <p className="mt-3 text-[10px] text-emerald-400 font-bold">● Active catalog sync (Bypassed 1k limit)</p>
        </div>

        <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 border-2 border-slate-800 rounded-3xl p-4 sm:p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Store On-Hand Total Volume</p>
              <p className="text-2xl sm:text-3xl font-black text-white mt-1 font-mono">{totalStockUnits.toLocaleString()} <span className="text-xs font-sans text-emerald-400 font-bold">units</span></p>
            </div>
            <div className="p-2.5 sm:p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-emerald-400">
              <Boxes className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
          </div>
          <p className="mt-3 text-[10px] text-emerald-400 font-bold">● Real-time store availability</p>
        </div>

        <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950/40 border-2 border-slate-800 rounded-3xl p-4 sm:p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Active Regional Outlets</p>
              <p className="text-2xl sm:text-3xl font-black text-white mt-1 font-mono">{STORES.length - 1} <span className="text-xs font-sans text-amber-400 font-bold">branches</span></p>
            </div>
            <div className="p-2.5 sm:p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-amber-400">
              <Store className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
          </div>
          <p className="mt-3 text-[10px] text-amber-400 font-bold">● Multi-location retail network</p>
        </div>
      </section>

      {/* Compact Single-Row Control Navigation & Filter Bar */}
      <section className="bg-slate-900/90 backdrop-blur-md border-2 border-slate-800 rounded-2xl p-2 flex flex-col xl:flex-row gap-2 items-stretch xl:items-center justify-between sticky top-2 sm:top-4 z-30 shadow-2xl">
        <div className="flex items-center gap-1.5 overflow-x-auto shrink-0">
          <button
            onClick={() => setActiveTab("products")}
            className={`py-2 px-3 rounded-xl text-[11px] font-black uppercase tracking-wide whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 border ${
              activeTab === "products"
                ? "bg-gradient-to-r from-indigo-600 to-indigo-500 text-white shadow-md shadow-indigo-600/20 border-indigo-400/60"
                : "bg-slate-950/60 text-slate-400 hover:text-white border-slate-800 hover:bg-slate-800/60"
            }`}
          >
            <Package className="h-3.5 w-3.5 shrink-0" />
            <span>Products</span>
          </button>

          <button
            onClick={() => setActiveTab("inventory")}
            className={`py-2 px-3 rounded-xl text-[11px] font-black uppercase tracking-wide whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 border ${
              activeTab === "inventory"
                ? "bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md shadow-amber-500/20 border-amber-400/60"
                : "bg-slate-950/60 text-slate-400 hover:text-white border-slate-800 hover:bg-slate-800/60"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span>Live Stock</span>
          </button>

          <button
            onClick={() => setActiveTab("history")}
            className={`py-2 px-3 rounded-xl text-[11px] font-black uppercase tracking-wide whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 border ${
              activeTab === "history"
                ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-600/20 border-emerald-400/60"
                : "bg-slate-950/60 text-slate-400 hover:text-white border-slate-800 hover:bg-slate-800/60"
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" />
            <span>Stock History</span>
          </button>

          <button
            onClick={() => setActiveTab("replenishment")}
            className={`py-2 px-3 rounded-xl text-[11px] font-black uppercase tracking-wide whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 border ${
              activeTab === "replenishment"
                ? "bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-md shadow-sky-600/20 border-sky-400/60"
                : "bg-slate-950/60 text-slate-400 hover:text-white border-slate-800 hover:bg-slate-800/60"
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5 shrink-0" />
            <span>Replenishment</span>
          </button>
        </div>

        {activeTab !== "replenishment" && (
          <div className="flex items-center gap-2 w-full xl:w-auto">
            <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 flex items-center gap-2 flex-1 xl:w-60">
              <Search className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              <input
                type="text"
                placeholder={
                  activeTab === "products"
                    ? "Search product, style, SKU..."
                    : activeTab === "inventory"
                    ? "Search store, style, SKU..."
                    : "Search audit history..."
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
              />
            </div>

            {(activeTab === "products" || activeTab === "inventory") && (
              <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 flex items-center w-48 shrink-0">
                <select
                  value={selectedStore}
                  onChange={(e) => setSelectedStore(e.target.value)}
                  className="w-full bg-transparent text-xs font-black text-emerald-400 focus:outline-none cursor-pointer"
                >
                  {STORES.map((store) => (
                    <option key={store} value={store} className="bg-slate-900 text-white font-normal">
                      {store}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}
      </section>

      {/* TAB 1: PRODUCTS CATALOG */}
      {activeTab === "products" && (
        <section className="bg-slate-900/80 border-2 border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
          {loading ? (
            <div className="p-16 text-center space-y-3">
              <div className="w-8 h-8 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-xs text-slate-400">Synchronizing products database...</p>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="p-16 text-center text-sm font-bold text-white">No products found matching your filter.</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[900px]">
                  <thead>
                    <tr className="bg-slate-950 border-b-2 border-slate-800 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      <th className="py-4 px-5">Style Code</th>
                      <th className="py-4 px-5">SKU</th>
                      <th className="py-4 px-5">Product Name</th>
                      <th className="py-4 px-5">Description</th>
                      <th className="py-4 px-5">Category</th>
                      <th className="py-4 px-5">Department</th>
                      <th className="py-4 px-5">Color</th>
                      <th className="py-4 px-5">Size</th>
                      <th className="py-4 px-5 text-right">Price</th>
                      <th className="py-4 px-5 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {paginatedProducts.map((product, index) => (
                      <tr key={product.id} className={`hover:bg-indigo-500/5 transition ${index % 2 === 0 ? "bg-slate-900/30" : "bg-slate-900/80"}`}>
                        <td className="py-3.5 px-5 font-mono font-bold text-slate-200">{product.style_code}</td>
                        <td className="py-3.5 px-5 font-mono font-bold text-blue-400">{product.sku}</td>
                        <td className="py-3.5 px-5 font-bold text-white max-w-xs truncate">{product.style_name}</td>
                        <td className="py-3.5 px-5 text-slate-400 max-w-xs truncate">{product.description || "-"}</td>
                        <td className="py-3.5 px-5 text-slate-300 font-semibold">{product.category !== "-" ? product.category : "-"}</td>
                        <td className="py-3.5 px-5 text-slate-400">{product.department !== "-" ? product.department : "-"}</td>
                        <td className="py-3.5 px-5 text-slate-400">{product.color !== "-" ? product.color : "-"}</td>
                        <td className="py-3.5 px-5 text-slate-400 font-mono">{product.size !== "-" ? product.size : "-"}</td>
                        <td className="py-3.5 px-5 text-right font-mono font-black text-emerald-400">
                          ₱{Number(product.price).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="py-3.5 px-5 text-center">
                          <div className="flex items-center justify-center space-x-1.5">
                            <button onClick={() => setEditingProduct(product)} className="bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/40 font-bold px-2.5 py-1.5 rounded-xl text-[11px] cursor-pointer inline-flex items-center gap-1">
                              <Edit3 className="h-3 w-3" /><span>Edit</span>
                            </button>
                            <button onClick={() => handleDeleteProduct(product.id, product.style_name)} className="bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 font-bold px-2.5 py-1.5 rounded-xl text-[11px] cursor-pointer inline-flex items-center gap-1">
                              <Trash2 className="h-3 w-3" /><span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="bg-slate-950 border-t-2 border-slate-800 p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-xs text-slate-400">
                  <span>Showing <strong className="text-white">{prodStartIndex + 1}</strong> to <strong className="text-white">{prodEndIndex}</strong> of <strong className="text-white">{filteredProducts.length}</strong></span>
                  <select value={prodItemsPerPage} onChange={(e) => setProdItemsPerPage(Number(e.target.value))} className="bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300 rounded-xl px-2.5 py-1">
                    <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setCurrentProdPage((p) => Math.max(p - 1, 1))} disabled={currentProdPage === 1} className="bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-300 font-bold px-3.5 py-1.5 rounded-xl text-xs cursor-pointer">Previous</button>
                  <span className="text-xs text-slate-400 font-mono">Page {currentProdPage} of {totalProdPages}</span>
                  <button onClick={() => setCurrentProdPage((p) => Math.min(p + 1, totalProdPages))} disabled={currentProdPage === totalProdPages} className="bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-300 font-bold px-3.5 py-1.5 rounded-xl text-xs cursor-pointer">Next</button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 2: LIVE INVENTORY */}
      {activeTab === "inventory" && (
        <section className="bg-slate-900/80 border-2 border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
          {loading ? (
            <div className="p-16 text-center space-y-3">
              <div className="w-8 h-8 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-xs text-slate-400">Fetching live store inventory...</p>
            </div>
          ) : filteredInventory.length === 0 ? (
            <div className="p-16 text-center text-sm font-bold text-white">No inventory stock records found.</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-slate-950 border-b-2 border-slate-800 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      <th className="py-4 px-5">Store Location</th>
                      <th className="py-4 px-5">Style Code</th>
                      <th className="py-4 px-5">SKU</th>
                      <th className="py-4 px-5">Product Name</th>
                      <th className="py-4 px-5 text-center">Live On-Hand Stock</th>
                      <th className="py-4 px-5 text-center">Quick Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {paginatedInventory.map((item, index) => (
                      <tr key={item.id} className={`hover:bg-amber-500/5 transition ${index % 2 === 0 ? "bg-slate-900/30" : "bg-slate-900/80"}`}>
                        <td className="py-3.5 px-5 font-bold text-emerald-400">{item.store}</td>
                        <td className="py-3.5 px-5 font-mono font-bold text-slate-200">{item.style_code}</td>
                        <td className="py-3.5 px-5 font-mono font-bold text-blue-400">{item.sku || "-"}</td>
                        <td className="py-3.5 px-5 font-bold text-white max-w-xs truncate">{item.style_name || "Unassigned Item"}</td>
                        <td className="py-3.5 px-5 text-center font-mono">
                          <span className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-3.5 py-1 rounded-2xl text-xs font-black">{Number(item.current_stock) || 0} pcs</span>
                        </td>
                        <td className="py-3.5 px-5 text-center">
                          <button onClick={() => handleOpenStockEdit(item)} className="bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-bold px-3.5 py-1.5 rounded-xl text-xs cursor-pointer inline-flex items-center gap-1.5">
                            <SlidersHorizontal className="h-3.5 w-3.5" /><span>Update Stock</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="bg-slate-950 border-t-2 border-slate-800 p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-xs text-slate-400">
                  <span>Showing <strong className="text-white">{invStartIndex + 1}</strong> to <strong className="text-white">{invEndIndex}</strong> of <strong className="text-white">{filteredInventory.length}</strong></span>
                  <select value={invItemsPerPage} onChange={(e) => setInvItemsPerPage(Number(e.target.value))} className="bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300 rounded-xl px-2.5 py-1">
                    <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setCurrentInvPage((p) => Math.max(p - 1, 1))} disabled={currentInvPage === 1} className="bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-300 font-bold px-3.5 py-1.5 rounded-xl text-xs cursor-pointer">Previous</button>
                  <span className="text-xs text-slate-400 font-mono">Page {currentInvPage} of {totalInvPages}</span>
                  <button onClick={() => setCurrentInvPage((p) => Math.min(p + 1, totalInvPages))} disabled={currentInvPage === totalInvPages} className="bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-300 font-bold px-3.5 py-1.5 rounded-xl text-xs cursor-pointer">Next</button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: STOCK HISTORY */}
      {activeTab === "history" && (
        <section className="bg-slate-900/80 border-2 border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
          {loading ? (
            <div className="p-16 text-center space-y-3">
              <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-xs text-slate-400">Fetching stock history audit logs...</p>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="p-16 text-center text-sm font-bold text-white">No stock history audit records found.</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[850px]">
                  <thead>
                    <tr className="bg-slate-950 border-b-2 border-slate-800 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      <th className="py-4 px-5">Timestamp</th>
                      <th className="py-4 px-5">Store Outlet</th>
                      <th className="py-4 px-5">Style Code / SKU</th>
                      <th className="py-4 px-5">Product Name</th>
                      <th className="py-4 px-5 text-center">Stock Change</th>
                      <th className="py-4 px-5">Changed By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {paginatedHistory.map((hist, index) => {
                      const diff = hist.new_stock - hist.old_stock;
                      return (
                        <tr key={hist.id} className={`hover:bg-emerald-500/5 transition ${index % 2 === 0 ? "bg-slate-900/30" : "bg-slate-900/80"}`}>
                          <td className="py-3.5 px-5 font-mono text-slate-400 text-[11px]">{new Date(hist.created_at).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                          <td className="py-3.5 px-5 font-bold text-emerald-400">{hist.store}</td>
                          <td className="py-3.5 px-5">
                            <div className="font-mono font-bold text-slate-200">{hist.style_code}</div>
                            <div className="font-mono text-[10px] text-blue-400">{hist.sku}</div>
                          </td>
                          <td className="py-3.5 px-5 font-bold text-white max-w-xs truncate">{hist.style_name}</td>
                          <td className="py-3.5 px-5 text-center font-mono font-bold">
                            <span className="bg-slate-950 border border-slate-800 px-3 py-1 rounded-xl inline-flex items-center gap-2">
                              <span className="text-slate-400">{hist.old_stock}</span>
                              <span className="text-slate-600">→</span>
                              <span className="text-emerald-400">{hist.new_stock}</span>
                              <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${diff >= 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>{diff >= 0 ? `+${diff}` : diff}</span>
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-indigo-300 font-semibold">{hist.changed_by}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="bg-slate-950 border-t-2 border-slate-800 p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-xs text-slate-400">
                  <span>Showing <strong className="text-white">{histStartIndex + 1}</strong> to <strong className="text-white">{histEndIndex}</strong> of <strong className="text-white">{filteredHistory.length}</strong></span>
                  <select value={histItemsPerPage} onChange={(e) => setHistItemsPerPage(Number(e.target.value))} className="bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300 rounded-xl px-2.5 py-1">
                    <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setCurrentHistPage((p) => Math.max(p - 1, 1))} disabled={currentHistPage === 1} className="bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-300 font-bold px-3.5 py-1.5 rounded-xl text-xs cursor-pointer">Previous</button>
                  <span className="text-xs text-slate-400 font-mono">Page {currentHistPage} of {totalHistPages}</span>
                  <button onClick={() => setCurrentHistPage((p) => Math.min(p + 1, totalHistPages))} disabled={currentHistPage === totalHistPages} className="bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-300 font-bold px-3.5 py-1.5 rounded-xl text-xs cursor-pointer">Next</button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 4: BUILT-IN REPLENISHMENT REQUESTS QUEUE */}
      {activeTab === "replenishment" && (
        <section className="bg-slate-900/80 border-2 border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
          <div className="p-4 sm:p-5 border-b-2 border-slate-800 bg-slate-950/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 text-white font-black text-xs uppercase tracking-wider mr-1">
                <ClipboardList className="w-4 h-4 text-sky-400" />
                <span>Replenishment Requests</span>
              </div>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                Total {requests.length}
              </span>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                Pending {requests.filter((r) => r.status === "PENDING").length}
              </span>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Approved {requests.filter((r) => r.status === "APPROVED").length}
              </span>

              {pendingInView.length > 0 && (
                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none bg-slate-950 border border-slate-800 px-2.5 py-1 rounded-xl">
                  <input
                    type="checkbox"
                    checked={allPendingSelected}
                    onChange={toggleSelectAllPendingReqs}
                    className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0"
                  />
                  <span>All ({pendingInView.length})</span>
                </label>
              )}

              {selectedReqIds.length > 0 && (
                <button
                  type="button"
                  disabled={bulkApproving}
                  onClick={handleBulkApprove}
                  className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-black px-3 py-1 rounded-xl text-[11px] cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>{bulkApproving ? "Approving..." : `Approve (${selectedReqIds.length})`}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reqStoreFilter}
                onChange={(e) => setReqStoreFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 text-xs font-bold text-slate-200 px-3 py-1.5 rounded-xl focus:outline-none focus:border-sky-500 cursor-pointer"
              >
                {STORES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>

              <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-0.5">
                {(["ALL", "PENDING", "APPROVED"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setReqStatusFilter(status)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase transition cursor-pointer ${
                      reqStatusFilter === status ? "bg-sky-600 text-white" : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={fetchReplenishmentRequests}
                className="bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 p-1.5 rounded-xl transition cursor-pointer"
                title="Refresh queue"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reqLoading ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          {reqError ? (
            <div className="p-8 text-center text-xs text-rose-300 font-bold">{reqError}</div>
          ) : reqLoading ? (
            <div className="p-12 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              <span>Loading replenishment requests...</span>
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500">
              No replenishment requests found for the selected filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {filteredRequests.map((req) => {
                const items = req.replenishment_request_items || [];
                const totalPcs = items.reduce((sum, i) => sum + (Number(i.requested_qty) || 0), 0);
                const isExpanded = !!expandedReqIds[req.id];
                const isApproved = req.status === "APPROVED";
                const isSelected = selectedReqIds.includes(req.id);

                return (
                  <div key={req.id} className="bg-slate-900/40 hover:bg-slate-900/70 transition">
                    <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        {!isApproved ? (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectOneReq(req.id)}
                            className="mt-1 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0 cursor-pointer shrink-0"
                          />
                        ) : (
                          <span className="w-3.5 shrink-0" />
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedReqIds((prev) => ({ ...prev, [req.id]: !prev[req.id] }))}
                          className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <span className="mt-0.5 text-slate-400 shrink-0">
                            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[11px] font-black text-sky-300 bg-sky-500/15 border border-sky-500/30 px-2 py-0.5 rounded-lg">
                                {formatTrackingId(req.tracking_no)}
                              </span>
                              <span className="text-sm font-bold text-white truncate">{req.store}</span>
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full border ${
                                  isApproved
                                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                    : "bg-amber-500/15 text-amber-300 border-amber-500/30"
                                }`}
                              >
                                {isApproved ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                                {req.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {new Date(req.created_at).toLocaleDateString("en-PH")} • {items.length} item{items.length === 1 ? "" : "s"} ({totalPcs} pcs)
                              {req.requested_by ? ` • ${req.requested_by}` : ""}
                              {req.notes ? ` • "${req.notes}"` : ""}
                            </p>
                          </div>
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
                        <button
                          type="button"
                          onClick={() => handleExportPDF(req)}
                          className="inline-flex items-center gap-1 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>

                        {!isApproved && (
                          <button
                            type="button"
                            disabled={approvingId === req.id || bulkApproving}
                            onClick={() => handleApproveRequest(req)}
                            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-slate-950 font-black px-3.5 py-1.5 rounded-xl text-xs transition cursor-pointer"
                          >
                            {approvingId === req.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                            <span>Approve</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-4 pl-11">
                        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-400">
                                <th className="py-2 px-3">Style Code</th>
                                <th className="py-2 px-3">SKU</th>
                                <th className="py-2 px-3">Product Name</th>
                                <th className="py-2 px-3">Size</th>
                                <th className="py-2 px-3">Color</th>
                                <th className="py-2 px-3 text-right">Price</th>
                                <th className="py-2 px-3 text-right">Qty</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                              {items.map((item) => {
                                const unitPrice = resolveItemPrice(item);
                                return (
                                  <tr key={item.id} className="hover:bg-slate-900/50">
                                    <td className="py-2 px-3 font-mono font-bold text-emerald-400">{item.style_code}</td>
                                    <td className="py-2 px-3 font-mono text-blue-400">{item.sku || "-"}</td>
                                    <td className="py-2 px-3 text-slate-200">
                                      <div>{item.description || item.style_code}</div>
                                      {item.price_status && (
                                        <span
                                          className={`inline-block mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                            item.price_status.toLowerCase().includes("markdown")
                                              ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                                              : "bg-slate-800 text-slate-300 border-slate-700"
                                          }`}
                                        >
                                          {item.price_status}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-300">{item.size || "-"}</td>
                                    <td className="py-2 px-3 text-slate-300">{item.color || "-"}</td>
                                    <td className="py-2 px-3 text-right font-mono text-emerald-300">
                                      {unitPrice > 0
                                        ? `₱${unitPrice.toLocaleString("en-PH", {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}`
                                        : "-"}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono font-black text-white">{item.requested_qty} pcs</td>
                                  </tr>
                                );
                              })}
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
      )}

      {/* CREATE PRODUCT MODAL */}
      {isCreatingProduct && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form onSubmit={handleCreateProductSubmit} className="bg-slate-900 border-2 border-slate-800 rounded-3xl w-full max-w-xl p-5 sm:p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b-2 border-slate-800 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-0.5 rounded-full">Catalog Creator</span>
                <h3 className="text-lg font-black text-white mt-1">Create New Product Item</h3>
              </div>
              <button type="button" onClick={() => setIsCreatingProduct(false)} className="text-slate-400 hover:text-white p-2 rounded-2xl hover:bg-slate-800 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-h-[60vh] overflow-y-auto pr-1">
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Style Code *</label><input type="text" required value={newProductForm.style_code} onChange={(e) => setNewProductForm({ ...newProductForm, style_code: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono" /></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">SKU *</label><input type="text" required value={newProductForm.sku} onChange={(e) => setNewProductForm({ ...newProductForm, sku: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono" /></div>
              <div className="sm:col-span-2"><label className="text-[10px] font-bold uppercase text-slate-400">Style Name *</label><input type="text" required value={newProductForm.style_name} onChange={(e) => setNewProductForm({ ...newProductForm, style_name: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white" /></div>
              <div className="sm:col-span-2"><label className="text-[10px] font-bold uppercase text-slate-400">Description</label><textarea rows={2} value={newProductForm.description} onChange={(e) => setNewProductForm({ ...newProductForm, description: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white resize-none" /></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Category</label><select value={newProductForm.category} onChange={(e) => setNewProductForm({ ...newProductForm, category: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"><option value="">Select...</option>{availableCategories.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Department</label><select value={newProductForm.department} onChange={(e) => setNewProductForm({ ...newProductForm, department: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"><option value="">Select...</option>{availableDepartments.map((d) => <option key={d} value={d}>{d}</option>)}</select></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Color</label><select value={newProductForm.color} onChange={(e) => setNewProductForm({ ...newProductForm, color: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"><option value="">Select...</option>{availableColors.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Size</label><select value={newProductForm.size} onChange={(e) => setNewProductForm({ ...newProductForm, size: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"><option value="">Select...</option>{availableSizes.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
              <div className="sm:col-span-2"><label className="text-[10px] font-bold uppercase text-slate-400">Price (₱) *</label><input type="number" step="0.01" required value={newProductForm.price} onChange={(e) => setNewProductForm({ ...newProductForm, price: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono font-bold" /></div>
            </div>
            <div className="pt-3 flex justify-end gap-2 border-t-2 border-slate-800">
              <button type="button" onClick={() => setIsCreatingProduct(false)} className="bg-slate-950 hover:bg-slate-800 text-slate-300 font-bold px-4 py-2.5 rounded-xl text-xs border border-slate-800 cursor-pointer">Cancel</button>
              <button type="submit" disabled={isCreatingLoading} className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold px-6 py-2.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer"><PlusCircle className="h-4 w-4" /><span>Save Product</span></button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT PRODUCT MODAL */}
      {editingProduct && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form onSubmit={handleSaveProductEdit} className="bg-slate-900 border-2 border-slate-800 rounded-3xl w-full max-w-xl p-5 sm:p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b-2 border-slate-800 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 px-3 py-0.5 rounded-full">Catalog Editor</span>
                <h3 className="text-lg font-black text-white mt-1">Edit Product Record</h3>
              </div>
              <button type="button" onClick={() => setEditingProduct(null)} className="text-slate-400 hover:text-white p-2 rounded-2xl hover:bg-slate-800 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-h-[60vh] overflow-y-auto pr-1">
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Style Code</label><input type="text" required value={editingProduct.style_code} onChange={(e) => setEditingProduct({ ...editingProduct, style_code: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono" /></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">SKU</label><input type="text" required value={editingProduct.sku} onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono" /></div>
              <div className="sm:col-span-2"><label className="text-[10px] font-bold uppercase text-slate-400">Style Name</label><input type="text" required value={editingProduct.style_name} onChange={(e) => setEditingProduct({ ...editingProduct, style_name: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white" /></div>
              <div className="sm:col-span-2"><label className="text-[10px] font-bold uppercase text-slate-400">Description</label><textarea rows={2} value={editingProduct.description || ""} onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white resize-none" /></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Category</label><select value={editingProduct.category || ""} onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"><option value="-">Select...</option>{availableCategories.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Department</label><select value={editingProduct.department || ""} onChange={(e) => setEditingProduct({ ...editingProduct, department: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"><option value="-">Select...</option>{availableDepartments.map((d) => <option key={d} value={d}>{d}</option>)}</select></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Color</label><select value={editingProduct.color || ""} onChange={(e) => setEditingProduct({ ...editingProduct, color: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"><option value="-">Select...</option>{availableColors.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              <div><label className="text-[10px] font-bold uppercase text-slate-400">Size</label><select value={editingProduct.size || ""} onChange={(e) => setEditingProduct({ ...editingProduct, size: e.target.value })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"><option value="-">Select...</option>{availableSizes.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
              <div className="sm:col-span-2"><label className="text-[10px] font-bold uppercase text-slate-400">Price (₱)</label><input type="number" step="0.01" required value={editingProduct.price} onChange={(e) => setEditingProduct({ ...editingProduct, price: Number(e.target.value) })} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono font-bold" /></div>
            </div>
            <div className="pt-3 flex justify-end gap-2 border-t-2 border-slate-800">
              <button type="button" onClick={() => setEditingProduct(null)} className="bg-slate-950 hover:bg-slate-800 text-slate-300 font-bold px-4 py-2.5 rounded-xl text-xs border border-slate-800 cursor-pointer">Cancel</button>
              <button type="submit" className="bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold px-6 py-2.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer"><Save className="h-4 w-4" /><span>Save Changes</span></button>
            </div>
          </form>
        </div>
      )}

      {/* UPDATE LIVE STOCK MODAL */}
      {editingStockItem && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form onSubmit={handleSaveStockEdit} className="bg-slate-900 border-2 border-slate-800 rounded-3xl w-full max-w-md p-5 sm:p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b-2 border-slate-800 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-400 bg-amber-500/10 border border-amber-500/20 px-3 py-0.5 rounded-full">Stock Adjuster</span>
                <h3 className="text-lg font-black text-white mt-1">Update Live On-Hand Stock</h3>
              </div>
              <button type="button" onClick={() => setEditingStockItem(null)} className="text-slate-400 hover:text-white p-2 rounded-2xl hover:bg-slate-800 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            {stockModalError && (
              <div className="bg-rose-500/10 border border-rose-500/40 text-rose-300 p-3 rounded-xl text-xs font-bold">{stockModalError}</div>
            )}
            <div className="space-y-2 font-mono text-xs text-slate-300 bg-slate-950 p-4 rounded-2xl border border-slate-800">
              <div className="flex justify-between"><span className="text-slate-500">Store:</span><span className="text-emerald-400 font-bold">{editingStockItem.store}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Product:</span><span className="text-white font-bold truncate max-w-[200px]">{editingStockItem.style_name}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Style / SKU:</span><span className="text-blue-400">{editingStockItem.style_code} ({editingStockItem.sku || "-"})</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Current:</span><span className="text-amber-400 font-bold">{editingStockItem.current_stock} pcs</span></div>
            </div>
            <div>
              <label className="text-xs font-bold uppercase text-slate-400">New Live On-Hand Quantity (pcs) *</label>
              <input type="number" min="0" required value={newStockValue} onChange={(e) => setNewStockValue(e.target.value)} className="w-full mt-1 bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-lg text-emerald-400 font-mono font-black text-center" />
            </div>
            <div className="pt-3 flex justify-end gap-2 border-t-2 border-slate-800">
              <button type="button" onClick={() => setEditingStockItem(null)} disabled={isUpdatingStock} className="bg-slate-950 hover:bg-slate-800 text-slate-300 font-bold px-4 py-2.5 rounded-xl text-xs border border-slate-800 cursor-pointer">Cancel</button>
              <button type="submit" disabled={isUpdatingStock} className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold px-6 py-2.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer"><Save className="h-4 w-4" /><span>{isUpdatingStock ? "Updating..." : "Update Stock"}</span></button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}