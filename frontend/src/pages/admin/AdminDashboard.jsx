import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FaPlus,
  FaPaperPlane,
  FaPhoneAlt,
  FaRegEnvelope,
  FaBullhorn,
  FaEdit,
  FaTrash,
  FaCopy,
  FaExternalLinkAlt,
  FaEye,
  FaCheck,
  FaTimes,
  FaMoneyBillWave,
} from "react-icons/fa";
import { FiArrowLeft } from "react-icons/fi";
import dayjs from "dayjs";
import html2canvas from "html2canvas";
import { FiDownload } from "react-icons/fi";
import API, { BACKEND_URL } from "../../api";
import { getSocket } from "../../socket";

const FINISHED_STATUSES = ["delivered", "canceled", "no_show"];

const FOOD_NAMES = {
  ertib: "Ertib",
  wrap: "Wrap",
  sambusa: "Sambusa",
  boiled_egg: "Boiled Egg",
  fetira: "Fetira",
  donut: "Donut",
};
// Old orders may have no food type; they were all ertib.
const getItemFood = (item) =>
  FOOD_NAMES[item?.foodType] ? item.foodType : "ertib";

export default function AdminDashboard({ user }) {
  const [orders, setOrders] = useState([]);
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedDate, setSelectedDate] = useState(dayjs());
  const [selectedLocation, setSelectedLocation] = useState("All");
  const [selectedFood, setSelectedFood] = useState("All"); // admins and suppliers
  const [checkedItems, setCheckedItems] = useState({});
  const [trackingSearch, setTrackingSearch] = useState("");
  const [prevStatuses, setPrevStatuses] = useState({});
  const [pricing, setPricing] = useState(null);

  // Modal states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [smsModalOpen, setSmsModalOpen] = useState(false);
  const [smsTitle, setSmsTitle] = useState("");
  const [smsMessage, setSmsMessage] = useState("");
  const [smsDay, setSmsDay] = useState(""); // Mon, Tue, etc.
  const [smsSending, setSmsSending] = useState(false);
  const [toast, setToast] = useState(null);
  const [bulkStatus, setBulkStatus] = useState(null); // change waiting for confirmation
  const [proofModalOrder, setProofModalOrder] = useState(null);
  const [partialAmountInput, setPartialAmountInput] = useState("");

  const getReceiptUrl = (path) => {
    if (!path) return null;
    if (path.startsWith("http://") || path.startsWith("https://")) return path;
    return `${BACKEND_URL}${path}`;
  };


  const roleLower = (user?.role || "").toLowerCase();
  const isEmploy = roleLower === "employ" || roleLower === "employee";
  const isSupleyer = roleLower === "supleyer";
  const isAdmin = roleLower === "admin";
  const canManageStatus = isAdmin || isEmploy;

  const token = localStorage.getItem("token");

  // background: refresh in place, without hiding the list someone is using.
  const fetchOrders = async (date, { background = false } = {}) => {
    try {
      if (!background) setLoading(true);
      setMessage("");
      const token = localStorage.getItem("token");

      const [onlineResult, manualResult] = await Promise.allSettled([
        API.get("/orders", {
          headers: { Authorization: `Bearer ${token}` },
          params: { date: date.format("YYYY-MM-DD") },
        }),
        API.get("/orders/manual-orders", {
          headers: { Authorization: `Bearer ${token}` },
          params: { date: date.format("YYYY-MM-DD") },
        }),
      ]);

      const onlineOrders =
        onlineResult.status === "fulfilled"
          ? (onlineResult.value.data.data || []).map((o) => ({
              ...o,
              source: "online",
            }))
          : [];

      const manualOrders =
        manualResult.status === "fulfilled"
          ? (manualResult.value.data || []).map((o) => ({
              ...o,
              source: "manual",
            }))
          : [];

      if (
        onlineResult.status === "rejected" &&
        manualResult.status === "rejected"
      ) {
        throw onlineResult.reason || manualResult.reason;
      }

      if (
        onlineResult.status === "rejected" ||
        manualResult.status === "rejected"
      ) {
        setMessage(
          "⚠️ Some order sources failed to load. Showing available data.",
        );
      }

      // Merge and deduplicate orders by a robust composite key.
      const merged = [...onlineOrders, ...manualOrders];

      const getCompositeKey = (o) => {
        if (o?.trackingCode) return `tc:${String(o.trackingCode)}`;
        if (o?.id) return `id:${String(o.id)}`;
        if (o?._id) return `_id:${String(o._id)}`;
        // Fallback to phone+customer+total to detect same orders without ids
        const phone = (o?.phone || "").toString().trim();
        const name = (o?.customerName || "").toString().trim();
        const total = (o?.total ?? o?.totalPrice ?? o?.amount ?? "").toString();
        if (phone || name || total) return `fallback:${phone}|${name}|${total}`;
        return `rand:${Math.random().toString(36).slice(2)}`;
      };

      const mergeOrders = (existing, incoming) => {
        // Prefer manual values but merge non-empty fields from either side
        const preferIncoming = incoming.source === "manual";
        const merged = { ...existing };
        Object.keys(incoming).forEach((k) => {
          const val = incoming[k];
          if (val === undefined || val === null || val === "") return;
          if (k === "items" && Array.isArray(val) && val.length > 0) {
            merged.items = val;
            return;
          }
          // If existing has empty and incoming has value, take incoming
          if (
            merged[k] === undefined ||
            merged[k] === null ||
            merged[k] === ""
          ) {
            merged[k] = val;
            return;
          }
          // If prefer incoming (manual), overwrite
          if (preferIncoming) merged[k] = val;
        });
        // keep the source of the preferred order (manual if either is manual)
        merged.source =
          existing.source === "manual" || incoming.source === "manual"
            ? "manual"
            : existing.source || incoming.source;
        return merged;
      };

      const dedupMap = merged.reduce((acc, o) => {
        const key = getCompositeKey(o);
        if (!acc[key]) {
          acc[key] = { ...o };
        } else {
          acc[key] = mergeOrders(acc[key], o);
        }
        return acc;
      }, {});

      const dedupedOrders = Object.values(dedupMap);

      setOrders(dedupedOrders);

      // Store snapshot for status highlight using same deduping key
      const statusSnapshot = {};
      dedupedOrders.forEach((o) => {
        const idKey = o.id || o._id || o.trackingCode;
        if (idKey) statusSnapshot[idKey] = o.status;
      });
      setPrevStatuses((prev) => ({ ...prev, ...statusSnapshot }));

      if (!dedupedOrders.length) {
        setMessage(`📭 No orders found for ${date.format("YYYY-MM-DD")}`);
      }
    } catch (err) {
      console.error("Error fetching orders:", err);
      setMessage("❌ Failed to fetch orders");
      if (!background) setOrders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    const fetchPricing = async () => {
      try {
        const res = await API.get("/orders/pricing");
        if (res.data) {
          setPricing((prev) => ({ ...prev, ...res.data }));
        }
      } catch (err) {
        console.error("Failed to load pricing:", err);
      }
    };

    fetchPricing();
  }, []);

  useEffect(() => {
    const socket = getSocket();

    const handlePricingUpdated = (payload) => {
      if (payload && typeof payload === "object") {
        setPricing((prev) => ({ ...prev, ...payload }));
      }
    };

    socket.on("pricing:updated", handlePricingUpdated);

    return () => {
      socket.off("pricing:updated", handlePricingUpdated);
    };
  }, []);

  useEffect(() => {
    const socket = getSocket();

    // A bulk change sends one event per order; answer the burst with one refresh.
    let refreshTimer;
    const handleOrderChanged = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(
        () => fetchOrders(selectedDate, { background: true }),
        300,
      );
    };

    // App.jsx joins and leaves the staff room, so alerts keep working on other pages.
    socket.on("admin:orders-changed", handleOrderChanged);

    return () => {
      clearTimeout(refreshTimer);
      socket.off("admin:orders-changed", handleOrderChanged);
    };
  }, [selectedDate]);

  // Returns whether the change was saved.
  const updateStatus = async (id, newStatus) => {
    if (!canManageStatus) {
      setMessage("⛔ You do not have permission to update status.");
      return false;
    }
    try {
      const token = localStorage.getItem("token");

      // store old status for highlight
      const oldStatus = orders.find((o) => o.id === id)?.status;
      setPrevStatuses((prev) => ({ ...prev, [id]: oldStatus }));

      await API.put(
        `/orders/${id}/status`,
        { status: newStatus },
        { headers: { Authorization: `Bearer ${token}` } },
      );

      setOrders((prevOrders) =>
        (prevOrders || []).map((order) =>
          order.id === id ? { ...order, status: newStatus } : order,
        ),
      );

      // highlight for 3s
      setTimeout(
        () => setPrevStatuses((prev) => ({ ...prev, [id]: undefined })),
        3000,
      );

      setMessage("✅ Status updated successfully");
      return true;
    } catch (err) {
      console.error("Failed to update status:", err);
      setMessage("❌ Failed to update status");
      return false;
    }
  };

  const updatePaymentStatus = async (id, newPaymentStatus, amountPaid = null) => {
    if (!canManageStatus) {
      setMessage("⛔ You do not have permission to update payment status.");
      return;
    }
    try {
      const token = localStorage.getItem("token");
      const payload = { paymentStatus: newPaymentStatus };
      if (amountPaid !== null && !isNaN(Number(amountPaid))) {
        payload.amountPaid = Number(amountPaid);
      }

      const res = await API.put(
        `/orders/${id}/payment-status`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } },
      );

      const updated = res.data?.order;

      setOrders((prevOrders) =>
        (prevOrders || []).map((order) =>
          order.id === id
            ? {
                ...order,
                ...(updated || {}),
                paymentStatus: newPaymentStatus,
                ...(amountPaid !== null ? { amountPaid: Number(amountPaid) } : {}),
              }
            : order,
        ),
      );

      setMessage("✅ Payment status updated successfully");
      showToast(`Payment updated: ${newPaymentStatus}`);
    } catch (err) {
      console.error("Failed to update payment status:", err);
      setMessage("❌ Failed to update payment status");
      showToast("❌ Failed to update payment status");
    }
  };

  // Changing every listed order notifies every customer, so ask first and leave
  // finished orders alone.
  const requestBulkStatus = (newStatus) => {
    if (!newStatus) return;

    const orderIds = searchableOrders
      .filter((o) => !FINISHED_STATUSES.includes(o.status) && o.status !== newStatus)
      .map((o) => o._id || o.id)
      .filter(Boolean);
    if (orderIds.length === 0) {
      showToast(`No unfinished orders to change to ${newStatus}.`);
      return;
    }
    setBulkStatus({
      newStatus,
      orderIds,
      skippedCount: searchableOrders.length - orderIds.length,
    });
  };

  const confirmBulkStatus = async () => {
    const { newStatus, orderIds } = bulkStatus;
    setBulkStatus(null);

    // An order may have been finished or canceled while the question was open.
    const openIds = orderIds.filter((id) => {
      const current = orders.find((o) => (o._id || o.id) === id);
      return current && !FINISHED_STATUSES.includes(current.status);
    });
    const results = await Promise.all(
      openIds.map((id) => updateStatus(id, newStatus)),
    );
    const failed = results.filter((saved) => !saved).length;
    const changed = results.length - failed;
    const summary = `${changed} order${changed === 1 ? "" : "s"} changed to ${newStatus}`;
    showToast(failed ? `❌ ${failed} failed, ${summary}` : `✅ ${summary}`);
  };

  const openDeleteModal = (orderId) => {
    setSelectedOrderId(orderId);
    setDeleteModalOpen(true);
  };
  const closeDeleteModal = () => {
    setSelectedOrderId(null);
    setDeleteModalOpen(false);
  };
  const confirmDelete = async () => {
    if (!selectedOrderId) return;

    try {
      const token = localStorage.getItem("token");
      await API.delete(`/orders/${selectedOrderId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setMessage("🗑️ Order deleted successfully");
      fetchOrders(selectedDate);
    } catch (err) {
      console.error("Failed to delete order:", err);
      setMessage("❌ Failed to delete order");
    } finally {
      closeDeleteModal();
    }
  };

  const prevDay = () => setSelectedDate((prev) => prev.subtract(1, "day"));
  const nextDay = () => {
    const today = dayjs();
    setSelectedDate((prev) =>
      prev.isSame(today, "day") ? prev : prev.add(1, "day"),
    );
  };

  // Helper to determine unit price for an item when backend doesn't provide it
  const getUnitPrice = (item) => {
    if (!item || !pricing) return 0;
    if (item.foodType === "sambusa") {
      return Number(pricing.sambusaPrice) || 0;
    }

    if (item.foodType === "boiled_egg") {
      return (
        Number(pricing.boiledEggPrice) || Number(pricing.sambusaPrice) || 0
      );
    }

    if (item.foodType === "fetira") {
      const extraEggs = Math.max(0, Number(item.extraEggs) || 0);
      return (
        (Number(pricing.fetiraBasePrice) || 0) +
        extraEggs * (Number(pricing.fetiraExtraEggPrice) || 0)
      );
    }

    if (item.foodType === "donut") {
      const pairs = Number(item.donutPairsPerPackage) || 1;
      if (pairs === 1) {
        return (
          Number(pricing.donut1PairPackagePrice) ||
          (Number(pricing.donut2PairPackagePrice) || 0) / 2
        );
      }
      if (pairs === 2) return Number(pricing.donut2PairPackagePrice) || 0;
      if (pairs === 4) return Number(pricing.donut4PairPackagePrice) || 0;
      if (pairs === 6) return Number(pricing.donut6PairPackagePrice) || 0;
      const perPairRate =
        Number(pricing.donut1PairPackagePrice) ||
        (Number(pricing.donut2PairPackagePrice) || 0) / 2;
      return Math.max(0, perPairRate * pairs);
    }

    // Ertib and Wrap have separate base prices and shared extras.
    const type = (item?.ertibType || "").toLowerCase();
    const prefix = item.foodType === "wrap" ? "wrap" : "ertib";
    let base = Number(pricing[`${prefix}${type === "special" ? "Special" : "Normal"}Price`]) || 0;
    if (item?.extraKetchup) base += Number(pricing.extraKetchupPrice) || 0;
    if (item?.doubleFelafil) base += Number(pricing.doubleFelafilPrice) || 0;
    return base;
  };

  const getUnitEstimatedCost = (item) => {
    if (!item || !pricing) return 0;
    if (item.foodType === "sambusa") {
      return Number(pricing.sambusaCost) || 0;
    }

    if (item.foodType === "boiled_egg") {
      return Number(pricing.boiledEggCost) || Number(pricing.sambusaCost) || 0;
    }

    if (item.foodType === "fetira") {
      const extraEggs = Math.max(0, Number(item.extraEggs) || 0);
      return (
        (Number(pricing.fetiraBaseCost) || 0) +
        extraEggs * (Number(pricing.fetiraExtraEggCost) || 0)
      );
    }

    if (item.foodType === "donut") {
      const pairs = Number(item.donutPairsPerPackage) || 1;
      if (pairs === 1) {
        return (
          Number(pricing.donut1PairPackageCost) ||
          (Number(pricing.donut2PairPackageCost) || 0) / 2
        );
      }
      if (pairs === 2) return Number(pricing.donut2PairPackageCost) || 0;
      if (pairs === 4) return Number(pricing.donut4PairPackageCost) || 0;
      if (pairs === 6) return Number(pricing.donut6PairPackageCost) || 0;
      const perPairCost =
        Number(pricing.donut1PairPackageCost) ||
        (Number(pricing.donut2PairPackageCost) || 0) / 2;
      return Math.max(0, perPairCost * pairs);
    }

    const type = (item?.ertibType || "").toLowerCase();
    const prefix = item.foodType === "wrap" ? "wrap" : "ertib";
    let base = Number(pricing[`${prefix}${type === "special" ? "Special" : "Normal"}Cost`]) || 0;

    if (item?.extraKetchup) base += Number(pricing.extraKetchupCost) || 0;
    if (item?.doubleFelafil || item?.extraFelafil) {
      base += Number(pricing.doubleFelafilCost) || 0;
    }

    return base;
  };

  // Generate summary card
  const summary = {};
  let totalPrice = 0;
  let profit = 0;
  let sambusaProfit = 0;
  let boiledEggProfit = 0;
  let ertibProfit = 0;

  const isSelectedFood = (item) =>
    selectedFood === "All" || getItemFood(item) === selectedFood;
  // An order is listed when it contains the chosen food. The summary, totals
  // and report then count only that food from it.
  const filteredOrders = orders.filter(
    (order) =>
      (selectedLocation === "All" || order.location === selectedLocation) &&
      (selectedFood === "All" || (order.items || []).some(isSelectedFood)),
  );
  const filterLabel =
    [selectedLocation, FOOD_NAMES[selectedFood]]
      .filter((name) => name && name !== "All")
      .join(" · ") || "All";

  const normalizedSearch = trackingSearch.trim().toLowerCase();
  const searchableOrders = normalizedSearch
    ? filteredOrders.filter((order) => {
        const customerName = String(order.customerName || "").toLowerCase();
        const phone = String(order.phone || "").toLowerCase();
        const location = String(order.location || "").toLowerCase();
        const trackingCode = String(order.trackingCode || "").toLowerCase();
        const status = String(order.status || "").toLowerCase();
        const paymentStatus = String(
          order.paymentStatus || "unpaid",
        ).toLowerCase();

        return (
          customerName.includes(normalizedSearch) ||
          phone.includes(normalizedSearch) ||
          location.includes(normalizedSearch) ||
          trackingCode.includes(normalizedSearch) ||
          status.includes(normalizedSearch) ||
          paymentStatus.includes(normalizedSearch)
        );
      })
    : filteredOrders;

  // Foods ordered this day. A chosen food stays listed on days without it, so
  // changing the day never quietly switches back to all food.
  const foodOptions = Object.keys(FOOD_NAMES).filter(
    (food) =>
      food === selectedFood ||
      orders.some(
        (order) =>
          order.status !== "canceled" &&
          (order.items || []).some((item) => getItemFood(item) === food),
      ),
  );

  // Canceled orders stay in the list but are not cooked or paid for.
  searchableOrders.forEach((order) => {
    if (order.status === "canceled") return;
    if (!order.items || order.items.length === 0) return;

    order.items.filter(isSelectedFood).forEach((item) => {
      let key;
      const unitPrice = Number(item.unitPrice ?? getUnitPrice(item)) || 0;
      const qty = Number(item.quantity) || 0;
      const estimatedUnitCost = getUnitEstimatedCost(item);
      const lineProfit = (unitPrice - estimatedUnitCost) * qty;

      if (item.foodType === "sambusa") {
        key = "Sambusa";
        sambusaProfit += lineProfit;
      } else if (item.foodType === "boiled_egg") {
        key = "Boiled Egg";
        boiledEggProfit += lineProfit;
      } else if (item.foodType === "fetira") {
        const extraEggs = Math.max(0, Number(item.extraEggs) || 0);
        key =
          extraEggs > 0
            ? `Fetira (+${extraEggs} extra egg${extraEggs > 1 ? "s" : ""})`
            : "Fetira";
        ertibProfit += lineProfit;
      } else if (item.foodType === "donut") {
        const pairs = Number(item.donutPairsPerPackage) || 1;
        key = `Donut (${pairs} pairs/package)`;
        ertibProfit += lineProfit;
      } else {
        // Ertib logic
        const base = `${item.ertibType}${item.foodType === "wrap" ? " Wrap" : ""}`;

        // Ketchup/Spices
        let cond = "";
        if (item.ketchup && item.spices) cond = "Both";
        else if (item.ketchup) cond = "Ketchup";
        else if (item.spices) cond = "Spices";
        else cond = "Plain";

        key = `${base} ${cond}`;

        // FELAFIL logic
        if (!item.Felafil) {
          key += ", No Felafil";
        }

        // Extras
        if (item.extraKetchup) key += " + Extra Ketchup";
        if (item.doubleFelafil) key += " + Double Felafil";

        ertibProfit += lineProfit;
      }

      profit += lineProfit;
      summary[key] = (summary[key] || 0) + qty;
      totalPrice += item.lineTotal || qty * unitPrice;
    });
  });

  // ❌ REMOVE THIS (caused the error)
  // totalertibPrice = totalPrice - profit;

  // ✅ KEEP ONLY THIS
  const totalertibPrice = totalPrice - profit;

  const buildSummaryMessage = () => {
    let msg = `አሳላሙ ዐለይኩም ወረህመቱላህ ወበረካቱ Mom,\n\n`;

    Object.keys(summary || {}).forEach((key) => {
      msg += `${summary[key]} — ${key}\n`;
    });

    return msg.trim();
  };

  const statusColors = {
    pending: "bg-yellow-100 text-yellow-700 border-yellow-400",
    in_progress: "bg-blue-100 text-blue-700 border-blue-400",
    arrived: "bg-indigo-100 text-indigo-700 border-indigo-400",
    delivered: "bg-green-100 text-green-700 border-green-400",
    canceled: "bg-red-100 text-red-700 border-red-400",
    no_show: "bg-gray-200 text-gray-700 border-gray-400",
  };

  const paymentStatusColors = {
    paid: "bg-emerald-100 text-emerald-800 border-emerald-400",
    unpaid: "bg-red-100 text-red-700 border-red-400",
    pending_cash: "bg-teal-100 text-teal-800 border-teal-400",
    verifying: "bg-blue-100 text-blue-800 border-blue-400",
    partially_paid: "bg-orange-100 text-orange-800 border-orange-400",
    rejected: "bg-rose-100 text-rose-800 border-rose-400",
  };

  const toggleCheckbox = (key) => {
    setCheckedItems((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // ✅ Unique locations list
  const uniqueLocations = [
    "All",
    ...new Set((orders || []).map((o) => o.location)),
  ];

  let normalCount = 0;
  let specialCount = 0;
  let normalWrapCount = 0;
  let specialWrapCount = 0;
  let extraKetchupCount = 0;
  let doubleFelafilCount = 0;
  let sambusaCount = 0; // New
  let boiledEggCount = 0;
  let fetiraCount = 0;
  let donutPackageCount = 0;
  let donutTotalCount = 0;
  let totalPriceWithoutProfit = 0;

  filteredOrders.forEach((order) => {
    if (order.status === "canceled") return;
    if (!order.items || order.items.length === 0) return;

    order.items.filter(isSelectedFood).forEach((item) => {
      const qty = Number(item?.quantity) || 0;

      // Count by type
      if (item.foodType === "sambusa") {
        sambusaCount += qty; // count sambusa
      } else if (item.foodType === "boiled_egg") {
        boiledEggCount += qty;
      } else if (item.foodType === "fetira") {
        fetiraCount += qty;
      } else if (item.foodType === "donut") {
        const pairs = Number(item?.donutPairsPerPackage) || 1;
        donutPackageCount += qty;
        donutTotalCount += qty * pairs * 2;
      } else {
        const type = (item?.ertibType || "").toLowerCase();
        if (item.foodType === "wrap") {
          if (type === "normal") normalWrapCount += qty;
          if (type === "special") specialWrapCount += qty;
        } else {
          if (type === "normal") normalCount += qty;
          if (type === "special") specialCount += qty;
        }
        if (item?.extraKetchup) extraKetchupCount += qty;
        if (item?.doubleFelafil || item?.extraFelafil)
          doubleFelafilCount += qty;
      }

      const unitPrice = Number(item?.unitPrice ?? getUnitPrice(item)) || 0;
      const lineTotal = Number(item?.lineTotal ?? qty * unitPrice) || 0;
      const itemProfit =
        (unitPrice - Number(getUnitEstimatedCost(item) || 0)) * qty;
      totalPriceWithoutProfit += lineTotal - itemProfit;
    });
  });

  // New: download summary report
  const downloadSummaryReport = () => {
    const summaryCard = document.getElementById("hiddenSummaryCard");
    if (!summaryCard) return;

    html2canvas(summaryCard, { scale: 2 }).then((canvas) => {
      const link = document.createElement("a");
      const food = selectedFood === "All" ? "" : `_${FOOD_NAMES[selectedFood].replace(" ", "_")}`;
      link.download = `Ertib_Summary_${selectedDate.format("YYYY-MM-DD")}${food}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    });
  };
  const daysOfWeekAmharic = ["እሑድ", "ሰኞ", "ማክሰኞ", "ረቡዕ", "ሐሙስ", "ዓርብ", "ቅዳሜ"];

  const monthsOfEthiopiaAmharic = [
    "መስከረም",
    "ጥቅምት",
    "ህዳር",
    "ታኅሣሥ",
    "ጥር",
    "የካቲት",
    "መጋቢት",
    "ሚያዝያ",
    "ግንቦት",
    "ሰኔ",
    "ሐምሌ",
    "ነሐሴ",
    "ጳጉሜ",
  ];

  // Convert Gregorian to Ethiopian
  const toEthiopian = (gregDate) => {
    const gYear = gregDate.getFullYear();
    const gMonth = gregDate.getMonth() + 1; // 1-12
    const gDay = gregDate.getDate();

    let ethYear = gYear - 8;
    let newYear = new Date(gYear, 8, 11); // Sept 11

    // Leap year adjustment: Sept 12
    if ((gYear + 1) % 4 === 0) newYear = new Date(gYear, 8, 12);

    let diff = Math.floor((gregDate - newYear) / 86400000);
    if (diff < 0) {
      ethYear -= 1;
      newYear = new Date(gYear - 1, 8, 11);
      if (gYear % 4 === 0) newYear = new Date(gYear - 1, 8, 12);
      diff = Math.floor((gregDate - newYear) / 86400000);
    }

    let ethMonth = Math.floor(diff / 30) + 1;
    let ethDay = (diff % 30) + 1;

    // 13th month
    if (ethMonth > 13) {
      ethMonth = 13;
      ethDay = diff - 360 + 1;
    }

    const dayOfWeekAmh = daysOfWeekAmharic[gregDate.getDay()];
    const ethMonthAmh = monthsOfEthiopiaAmharic[ethMonth - 1];

    return `${dayOfWeekAmh}, ${ethMonthAmh} ${ethDay}`;
  };
  // Predefined promo messages
  const promoMessages = {
    Monday: `🍽️ Hungry? Fetan Delivery got you! 
➡️ Normal Ertib - 110 Birr
➡️ Special Ertib - 135 Birr

📲 Order online: https://fetan.delivery/
📞 Call us optionally: 0954724664`,
    Tuesday: `😋 Tuesday cravings? Fetan Delivery serves your favorite Ertib!
➡️ Normal 110 Birr, Special 135 Birr

📲 Order online: https://fetan.delivery/
📞 Call optionally: 0954724664`,
    Wednesday: `🍴 Midweek treat with Fetan Delivery! 
Normal - 110 Birr, Special - 135 Birr

📲 Order online: https://fetan.delivery/
📞 Call optionally: 0954724664`,
    Thursday: `🎉 Almost Friday! Grab your Ertib from Fetan Delivery
Normal - 110 Birr, Special - 135 Birr

📲 Order online: https://fetan.delivery/
📞 Call optionally: 0954724664`,
  };

  const foodFilter = (
    <select
      value={selectedFood}
      onChange={(e) => setSelectedFood(e.target.value)}
      aria-label="Filter by food"
      className="border rounded-md px-3 py-2 h-10 bg-white shadow-sm w-full sm:w-[220px]"
    >
      <option value="All">All food</option>
      {foodOptions.map((food) => (
        <option key={food} value={food}>
          {FOOD_NAMES[food]}
        </option>
      ))}
    </select>
  );

  const openSmsModal = () => setSmsModalOpen(true);
  const closeSmsModal = () => setSmsModalOpen(false);

  const handleDayChange = (e) => {
    const day = e.target.value;
    setSmsDay(day);
    setSmsMessage(promoMessages[day] || "");
  };

  // Lightweight toast helper
  const showToast = (msg, ms = 3000) => {
    setToast(msg);
    setTimeout(() => setToast(null), ms);
  };

  const sendBulkSMS = async () => {
    if (!smsMessage.trim()) {
      showToast("⚠️ Please enter a broadcast message");
      return;
    }

    setSmsSending(true);
    try {
      await API.post(
        "/orders/bulk-sms",
        {
          title: smsTitle.trim() || "Fetan Delivery Announcement 📢",
          message: smsMessage.trim(),
          day: smsDay,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      showToast("✅ Broadcast sent to all devices & users!");
      closeSmsModal();
      setSmsMessage("");
      setSmsTitle("");
    } catch (err) {
      console.error("Failed to send broadcast notification:", err);
      showToast("❌ Failed to send broadcast notification");
    } finally {
      setSmsSending(false);
    }
  };


  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <Link
        to="/"
        className="fixed top-4 left-4 z-50 inline-flex items-center gap-2 p-2 bg-amber-500 hover:bg-amber-600 text-white font-medium rounded-full shadow-lg transition-all duration-200"
      >
        <FiArrowLeft className="text-lg" />
      </Link>
      <div className="max-w-6xl mx-auto bg-white p-6 rounded-2xl shadow-md">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-bold text-amber-700">📦My Dashboard</h1>
          {isAdmin && (
            <Link
              to="/availability"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold hover:bg-amber-100 transition shadow-xs"
            >
              ⚙️ Operations & Availability
            </Link>
          )}
        </div>

        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center space-x-2">
            <button
              onClick={prevDay}
              className="bg-gray-300 px-3 py-1 rounded hover:bg-gray-400"
            >
              ⬅️
            </button>
            <span className="font-medium">
              {selectedDate.format("YYYY-MM-DD")}
            </span>
            <button
              onClick={nextDay}
              disabled={selectedDate.isSame(dayjs(), "day")}
              className={`px-3 py-1 rounded ${
                selectedDate.isSame(dayjs(), "day")
                  ? "bg-gray-200 text-gray-500 cursor-not-allowed"
                  : "bg-gray-300 hover:bg-gray-400"
              }`}
            >
              ➡️
            </button>
          </div>

          {/* Right side: Download + Plus button */}
          <div className="flex items-center space-x-2">
            {/* Download Summary Report Button */}
            {(isAdmin || isSupleyer) && searchableOrders.length > 0 && (
              <button
                onClick={downloadSummaryReport}
                className="bg-green-500 text-white p-2 rounded-md hover:bg-green-600 flex items-center justify-center"
                title="Download Summary Report"
              >
                <FiDownload />
              </button>
            )}

            {/* Plus button */}
            {(isAdmin || isEmploy) && (
              <Link
                to="/order"
                aria-label="Add order"
                title="Add order"
                className="bg-amber-500 text-white p-2 rounded-full hover:bg-amber-600"
              >
                <FaPlus />
              </Link>
            )}
          </div>
        </div>
        {/* Suppliers see only the summary, so the food filter is all they need. */}
        {orders.length > 0 && isSupleyer && (
          <div className="flex justify-end mb-4">{foodFilter}</div>
        )}
        {orders.length > 0 && !isSupleyer && (
          <div className="flex flex-wrap justify-end items-center gap-2 mb-4">
            {/* Search */}
            <input
              type="text"
              value={trackingSearch}
              onChange={(e) => setTrackingSearch(e.target.value)}
              placeholder="Search by tracking, name, phone, location, status"
              className="border rounded-md px-3 py-2 h-10 bg-white shadow-sm w-full sm:w-[320px]"
            />

            {/* Location Filter */}
            <select
              value={selectedLocation}
              onChange={(e) => setSelectedLocation(e.target.value)}
              className="border rounded-md px-3 py-2 h-10 bg-white shadow-sm w-full sm:w-[220px] whitespace-normal break-words"
            >
              {(uniqueLocations || []).map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            {isAdmin && foodFilter}

            {/* Update All Status */}
            {canManageStatus && (
              <select
                onChange={(e) => requestBulkStatus(e.target.value)}
                className="border rounded-md px-3 py-2 h-10 w-full sm:w-[220px] whitespace-normal break-words"
                aria-label="Change status of all listed orders"
                value=""
              >
                <option value="" disabled>
                  Change all to...
                </option>
                {[
                  "pending",
                  "in_progress",
                  "arrived",
                  "delivered",
                  "canceled",
                  "no_show",
                ].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* Hidden Summary Card for Download */}
        <div
          id="hiddenSummaryCard"
          style={{
            position: "absolute",
            left: "-9999px",
            top: "-9999px",
            width: "400px",
            padding: "20px",
            borderRadius: "16px",
            background: "linear-gradient(135deg, #fef3c7, #fcd34d)",
            border: "1px solid #fbbf24",
            color: "#1f2937",
            fontFamily: "sans-serif",
          }}
        >
          <h1
            style={{
              fontSize: "22px",
              fontWeight: "700",
              marginBottom: "12px",
              color: "#1f2937",
            }}
          >
            ERTIB SUMMARY REPORT
          </h1>

          {/* Ethiopian Date in Amharic */}
          <p style={{ marginBottom: "4px", fontWeight: "600" }}>
            ቀን : {toEthiopian(selectedDate.toDate())}
          </p>

          <p style={{ marginBottom: "12px", fontWeight: "600" }}>
            {filterLabel}
            {selectedFood !== "All" && " only"}
          </p>

          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "14px",
            }}
          >
            <thead style={{ backgroundColor: "#fef3c7" }}>
              <tr>
                <th style={{ border: "1px solid #fbbf24", padding: "4px" }}>
                  Item Type
                </th>
                <th style={{ border: "1px solid #fbbf24", padding: "4px" }}>
                  Quantity
                </th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Normal", normalCount, ["ertib"]],
                ["Special", specialCount, ["ertib"]],
                ["Normal Wrap (ቂጣ)", normalWrapCount, ["wrap"]],
                ["Special Wrap (ቂጣ)", specialWrapCount, ["wrap"]],
                ["Extra Ketchup", extraKetchupCount, ["ertib", "wrap"]],
                ["Double Felafil", doubleFelafilCount, ["ertib", "wrap"]],
                ["Sambusa", sambusaCount, ["sambusa"]],
                ["Boiled Egg", boiledEggCount, ["boiled_egg"]],
                ["Fetira", fetiraCount, ["fetira"]],
                ["Donut Packages", donutPackageCount, ["donut"]],
                ["Total Donuts", donutTotalCount, ["donut"]],
              ]
                .filter(([, , foods]) => selectedFood === "All" || foods.includes(selectedFood))
                .map(([name, count]) => (
                  <tr key={name}>
                    <td style={{ border: "1px solid #fbbf24", padding: "4px" }}>
                      {name}
                    </td>
                    <td style={{ border: "1px solid #fbbf24", padding: "4px" }}>
                      {count}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>

          <p
            style={{
              marginTop: "12px",
              fontWeight: "700",
              fontSize: "16px",
            }}
          >
            Total Price : {totalPriceWithoutProfit} Birr
          </p>

          <p
            style={{
              marginTop: "8px",
              fontSize: "12px",
              textAlign: "center",
            }}
          >
            Generated by Fetan Delivery System
          </p>
        </div>

        {selectedFood !== "All" && orders.length > 0 && filteredOrders.length === 0 && (
          <p className="text-center text-gray-500 mb-4">
            No {FOOD_NAMES[selectedFood]} ordered on this day
            {selectedLocation !== "All" && ` for ${selectedLocation}`}.
          </p>
        )}

        {/* Summary card */}
        {searchableOrders.length > 0 && (
          <div className="bg-amber-100 p-4 rounded-lg mb-4 shadow relative">
            {/* TOP RIGHT SEND SMS BUTTON */}
            {isAdmin && (
              <button
                title="Send summary SMS"
                onClick={() => {
                  const message = buildSummaryMessage();
                  console.log("Sending SMS message:\n", message);

                  const smsUrl = `sms:+251974149999?body=${encodeURIComponent(
                    message,
                  )}`;
                  window.location.href = smsUrl;
                }}
                className="absolute top-3 right-3 text-blue-600 hover:text-blue-800 p-2 rounded-full bg-blue-100 hover:bg-blue-200 shadow-sm transition flex items-center justify-center"
              >
                <FaPaperPlane className="text-md" />
              </button>
            )}

            <h2 className="font-semibold text-lg mb-2 pr-10">
              📊 Order Summary ({filterLabel})
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
              {Object.keys(summary || {}).map((key) => (
                <label
                  key={key}
                  className={`flex items-center justify-between bg-white p-2 rounded shadow cursor-pointer transition border ${
                    checkedItems[key]
                      ? "border-green-400 bg-green-50"
                      : "border-gray-200"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checkedItems[key] || false}
                      onChange={() => toggleCheckbox(key)}
                      className="accent-green-600"
                    />
                    <span className="font-medium text-gray-800">
                      {summary[key]} × {key}
                    </span>
                  </div>
                  {checkedItems[key] && (
                    <span className="text-green-600 font-semibold text-xs">
                      ✔
                    </span>
                  )}
                </label>
              ))}
            </div>

            {!isEmploy && !isSupleyer && (
              <div className="mt-2 text-sm font-medium">
                <p>Total costs price: {totalertibPrice} Birr</p>
                <p>Total Delivered Price: {totalPrice} Birr</p>
                {/* <p>Estimated Sambusa Profit: {Math.round(sambusaProfit)} Birr</p>
                <p>
                  Estimated Boiled Egg Profit: {Math.round(boiledEggProfit)} Birr
                </p>
                <p>Estimated Ertib Profit: {Math.round(ertibProfit)} Birr</p> */}
                <p>Estimated Profit: {profit} Birr</p>
              </div>
            )}
          </div>
        )}

        {isSupleyer ? null : loading ? (
          <p className="text-center text-gray-500">Loading orders...</p>
        ) : searchableOrders.length === 0 ? (
          <p className="text-center text-gray-500">
            {normalizedSearch && filteredOrders.length > 0
              ? "🔎 No orders matched your search."
              : message}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm border">
              <thead className="bg-amber-100">
                <tr>
                  <th className="p-3 text-left">Customer</th>
                  <th className="p-3 text-left">Phone</th>
                  <th className="p-3 text-left">Location</th>
                  <th className="p-3 text-left">Items</th>
                  <th className="p-3 text-left">Total(Birr)</th>
                  <th className="p-3 text-left">Tracking</th>
                  <th className="p-3 text-left">Status</th>
                  <th className="p-3 text-left">Payment</th>
                  {isAdmin && <th className="p-3 text-left">Actions</th>}
                </tr>
              </thead>

              <tbody>
                {(searchableOrders || []).map((order, idx) => {
                  const orderId = order._id || order.id;
                  // Use a stable unique key for React list rendering. We keep `orderId`
                  // for actions (update/delete) but use `orderKey` as the element key
                  // to avoid collisions when ids overlap between online/manual sources.
                  const orderKey = orderId
                    ? `${order.source || "o"}-${orderId}`
                    : `${order.source || "o"}-${idx}`;

                  // Build a professional tracking message depending on order status
                  const baseLink = `${window.location.origin}/track/${order.trackingCode}/`;
                  const trackingMessage = (() => {
                    const name = order.customerName || "Customer";
                    const code = order.trackingCode || orderId || "--";
                    const greeting =
                      order.source === "manual" ? "Hello" : `Hello ${name}`;
                    switch ((order.status || "").toLowerCase()) {
                      case "pending":
                        return `${greeting}! Your order (Code: ${code}) is confirmed. Thanks for your request — we’ll notify you once preparation begins. Track your order here: ${baseLink}`;

                      case "in_progress":
                        return `${greeting}! Good news — your order (Code: ${code}) is now being prepared and will be on its way shortly. Track its progress here: ${baseLink}`;

                      case "arrived":
                        return `${greeting}! Your order (Code: ${code}) has arrived. Please pick it up from the location you shared around ${
                          order.location || "your specified address"
                        }. Track it here: ${baseLink}`;

                      case "delivered":
                        return `${greeting}! Your order (Code: ${code}) has been delivered. Thank you for choosing Fetan Delivery! We’d be happy to serve you again — you can place next order during our service hours at https://fetan.delivery/. If you have feedback, just reply to this message.\n\nFor the latest Fetan Delivery news and menu updates, join our Telegram channel: https://t.me/fetandelivery_aastu`;

                      default:
                        return `${greeting}! Your order (Code: ${code}) is currently: ${
                          order.status || "unknown"
                        }. Track it here: ${baseLink}`;
                    }
                  })();

                  // Compute a safe displayed total for the order (fall back to items if needed)
                  const displayedTotal =
                    order.total ??
                    order.totalPrice ??
                    order.amount ??
                    (order.items || []).reduce((sum, it) => {
                      const q = Number(it?.quantity) || 0;
                      const up = Number(it?.unitPrice ?? getUnitPrice(it)) || 0;
                      const lt = Number(it?.lineTotal ?? q * up) || 0;
                      return sum + lt;
                    }, 0);

                  const paymentMessage = (() => {
                    const name = order.customerName || "Customer";
                    const code = order.trackingCode || orderId || "--";
                    const greeting =
                      order.source === "manual" ? "Hello" : `Hello ${name}`;
                    const totalBirr = Number(displayedTotal || 0).toFixed(2);
                    const payment = String(
                      order.paymentStatus || "unpaid",
                    ).toLowerCase();

                    if (payment === "paid") {
                      if (order.amountPaid && Number(order.amountPaid) > displayedTotal) {
                        const refundAmt = (Number(order.amountPaid) - displayedTotal).toFixed(2);
                        return `${greeting}! ✅ Your payment for order (Code: ${code}) is confirmed. Since you updated your order, an overpayment refund of ${refundAmt} Birr will be handed to you in cash upon delivery. Track your order here: ${baseLink}`;
                      }
                      return `${greeting}! ✅ We have received your payment for order (Code: ${code}). Your order is now confirmed and being processed. Track your order here: ${baseLink}`;
                    }

                    if (payment === "partially_paid") {
                      const paidAmt = Number(order.amountPaid || 0).toFixed(2);
                      const shortfall = Math.max(0, displayedTotal - Number(order.amountPaid || 0)).toFixed(2);
                      return `${greeting}! ⚠️ Please fulfill your remaining payment for order (Code: ${code}).\n\nTotal: ${totalBirr} Birr\nAlready Paid: ${paidAmt} Birr\nRemaining to Fulfill: ${shortfall} Birr\n\nPlease transfer the remaining ${shortfall} Birr and upload your screenshot on your tracking page:\n${baseLink}\n\nAccounts:\n🏦 CBE: 1000528463243\n📱 Telebirr / CBEBirr: 0954724664`;
                    }

                    return `${greeting}! 💳 Payment is still required for your order (Code: ${code}).\n\nAmount to pay: ${totalBirr} Birr\n\nYour order will NOT be confirmed until payment is completed.\n\nPayment options:\n🏦 CBE: 1000528463243 (Abdurazak Mohammed)\n📱 Telebirr / CBEBirr: 0954724664 (Abdurazak Mohammed)\n\n📸 After payment, upload your screenshot on tracking page:\n${baseLink}\nTelegram: https://t.me/ABDURAZACQ`;
                  })();

                  return (
                    <tr
                      key={orderKey}
                      className={`border-b hover:bg-gray-50 ${
                        order.source === "manual" ? "bg-yellow-50" : ""
                      }`} // highlight manual orders
                    >
                      {/* Customer */}
                      <td className="p-3">{order.customerName}</td>

                      {/* Phone */}
                      <td className="p-3">
                        <a
                          href={`tel:${order.phone}`}
                          className="flex items-center gap-1 text-blue-600 hover:text-blue-800 hover:underline"
                        >
                          <FaPhoneAlt className="text-sm" />
                          {order.phone}
                        </a>
                      </td>

                      {/* Location */}
                      <td className="p-3">{order.location}</td>

                      {/* Items */}
                      <td className="p-3">
                        {order.items.map((item, idx) => {
                          // Build food description dynamically
                          let foodDesc = "";

                          if (item.foodType === "sambusa") {
                            foodDesc = `${item.quantity} × Sambusa`;
                          } else if (item.foodType === "boiled_egg") {
                            foodDesc = `${item.quantity} × Boiled Egg`;
                          } else if (item.foodType === "fetira") {
                            const extraEggs = Math.max(
                              0,
                              Number(item.extraEggs) || 0,
                            );
                            foodDesc = `${item.quantity} × Fetira`;
                            if (extraEggs > 0) {
                              foodDesc += ` (+${extraEggs} extra egg${
                                extraEggs > 1 ? "s" : ""
                              })`;
                            }
                          } else if (item.foodType === "donut") {
                            const pairs =
                              Number(item.donutPairsPerPackage) || 1;
                            const qty = Number(item.quantity) || 0;
                            const totalDonuts = pairs * qty * 2;
                            foodDesc = `${qty} × Donut package (${pairs} pairs, ${totalDonuts} donuts total)`;
                          } else {
                            // Ertib base
                            foodDesc = `${item.quantity} × ${item.ertibType}${item.foodType === "wrap" ? " Wrap (ቂጣ)" : ""}`;

                            // Ketchup/Spices
                            if (item.ketchup && item.spices)
                              foodDesc += " Both";
                            else if (item.ketchup) foodDesc += " Ketchup";
                            else if (item.spices) foodDesc += " Spices";
                            else foodDesc += " Plain";

                            // Felafil check
                            if (!item.Felafil) foodDesc += ", No Felafil";

                            // Extras
                            if (item.extraKetchup)
                              foodDesc += ", Extra Ketchup";
                            if (item.doubleFelafil)
                              foodDesc += ", Double Felafil";
                          }

                          return (
                            <div
                              key={idx}
                              className="border border-gray-200 rounded-md p-2 mb-1 bg-gray-50"
                            >
                              <p className="font-semibold text-gray-800">
                                {foodDesc}
                              </p>
                            </div>
                          );
                        })}
                      </td>

                      {/* Total */}
                      <td className="p-3 font-semibold">{displayedTotal}</td>

                      {/* Tracking */}
                      <td className="p-3">
                        <div className="text-gray-800 font-semibold">
                          {order.trackingCode}
                        </div>
                        <a
                          href={`/track/${order.trackingCode}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 text-sm px-2 py-1 bg-blue-50 border border-blue-200 text-blue-700 rounded hover:bg-blue-100"
                          title="Open tracking page"
                        >
                          <FaExternalLinkAlt className="text-sm" />
                          <span className="hidden sm:inline">
                            Open Tracking
                          </span>
                        </a>
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(trackingMessage);
                            showToast("Tracking message copied!");
                          }}
                          title="Copy tracking message"
                          className="block mt-1 text-gray-600 hover:text-black p-1 rounded"
                          aria-label="Copy tracking message"
                        >
                          <FaCopy className="text-sm" />
                        </button>
                      </td>

                      {/* Status */}
                      <td className="p-3">
                        {canManageStatus ? (
                          <select
                            value={order.status}
                            onChange={(e) =>
                              updateStatus(orderId, e.target.value)
                            }
                            className={`border p-1 rounded-md font-medium ${
                              statusColors[order.status]
                            }`}
                          >
                            {[
                              "pending",
                              "in_progress",
                              "arrived",
                              "delivered",
                              "canceled",
                              "no_show",
                            ].map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`inline-flex rounded-md border px-2 py-1 text-xs font-semibold ${
                              statusColors[order.status] ||
                              "bg-gray-100 text-gray-700 border-gray-300"
                            }`}
                          >
                            {order.status}
                          </span>
                        )}
                      </td>

                      {/* Payment */}
                      <td className="p-3">
                        <div className="space-y-1.5">
                          {/* Method Badge & Inspect Button */}
                          <div className="flex flex-wrap items-center gap-1">
                            {order.paymentMethod === "cod" ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-teal-100 text-teal-800 border border-teal-300">
                                <FaMoneyBillWave className="text-teal-700" />
                                <span>COD (Cash)</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-gray-100 text-gray-700 border border-gray-300">
                                Online
                              </span>
                            )}

                            {/* Proof badge & inspect button if proof uploaded */}
                            {(order.paymentProofUrl || order.paymentStatus === "verifying" || order.paymentStatus === "partially_paid") && (
                              <button
                                type="button"
                                onClick={() => {
                                  setProofModalOrder(order);
                                  setPartialAmountInput(String(order.amountPaid || displayedTotal));
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-300 hover:bg-blue-200 transition cursor-pointer"
                                title="Inspect payment screenshot"
                              >
                                <FaEye />
                                <span>Inspect Proof</span>
                              </button>
                            )}

                            {/* Shortfall warning pill if order was edited and customer owes difference */}
                            {order.paymentStatus === "partially_paid" && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-black bg-orange-100 text-orange-950 border border-orange-300"
                                title={`Total: ${displayedTotal} Birr, Paid: ${order.amountPaid || 0} Birr`}
                              >
                                ⚠️ Owes: {(displayedTotal - (order.amountPaid || 0)).toFixed(0)} ETB
                              </span>
                            )}

                            {/* Extra on an approved receipt: a tip or a transfer fee */}
                            {order.paymentStatus === "paid" && (() => {
                              const extras = (Array.isArray(order.statusHistory) ? order.statusHistory : [])
                                .filter((entry) => entry?.type === "payment_extra");
                              const extraCents = extras.reduce((sum, entry) => sum + Math.round((Number(entry.amount) || 0) * 100), 0);
                              const extra = extraCents % 100 ? (extraCents / 100).toFixed(2) : String(extraCents / 100);
                              if (!(extraCents > 0)) return null;
                              return (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-black bg-emerald-100 text-emerald-950 border border-emerald-300"
                                  title={extras.map((entry) => entry.note).filter(Boolean).join(" ")}
                                >
                                  + {extra} ETB extra on receipt
                                </span>
                              );
                            })()}

                            {/* Overpayment / Refund pill if order was edited and customer paid more than total */}
                            {order.amountPaid > displayedTotal && order.paymentStatus === "paid" && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-black bg-purple-100 text-purple-950 border border-purple-300"
                                title={`Paid: ${order.amountPaid} Birr, New Total: ${displayedTotal} Birr`}
                              >
                                💵 Refund: {(order.amountPaid - displayedTotal).toFixed(0)} ETB
                              </span>
                            )}
                          </div>

                          {/* Quick Actions & Status Selector */}
                          {canManageStatus ? (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {/* 1-tap COD Mark Paid */}
                              {order.paymentMethod === "cod" && order.paymentStatus !== "paid" && (
                                <button
                                  type="button"
                                  onClick={() => updatePaymentStatus(orderId, "paid", displayedTotal)}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded shadow-xs transition cursor-pointer"
                                  title="Mark cash collected at door"
                                >
                                  ✓ Cash Paid
                                </button>
                              )}

                              <select
                                value={order.paymentStatus || (order.paymentMethod === "cod" ? "pending_cash" : "unpaid")}
                                onChange={(e) =>
                                  updatePaymentStatus(orderId, e.target.value)
                                }
                                className={`border p-1 rounded-md text-xs font-semibold ${
                                  paymentStatusColors[
                                    order.paymentStatus || "unpaid"
                                  ] || paymentStatusColors.unpaid
                                }`}
                              >
                                {[
                                  "unpaid",
                                  "pending_cash",
                                  "verifying",
                                  "partially_paid",
                                  "paid",
                                  "rejected",
                                ].map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>

                              {/* Send SMS & Copy buttons */}
                              <button
                                title="Send payment SMS"
                                onClick={() => {
                                  const smsUrl = `sms:${
                                    order.phone
                                  }?body=${encodeURIComponent(paymentMessage)}`;
                                  window.location.href = smsUrl;
                                }}
                                className="text-blue-600 hover:text-blue-800 p-1.5 rounded-full bg-blue-100 hover:bg-blue-200 shadow-sm transition flex items-center justify-center shrink-0"
                              >
                                <FaPaperPlane className="text-xs" />
                              </button>

                              <button
                                title="Copy payment message"
                                onClick={() => {
                                  navigator.clipboard.writeText(paymentMessage);
                                  showToast("Payment message copied!");
                                }}
                                className="text-gray-700 hover:text-gray-900 p-1.5 rounded-full bg-gray-100 hover:bg-gray-200 shadow-sm transition flex items-center justify-center shrink-0"
                              >
                                <FaCopy className="text-xs" />
                              </button>
                            </div>
                          ) : (
                            <span
                              className={`inline-flex rounded-md border px-2 py-1 text-xs font-semibold ${
                                paymentStatusColors[
                                  order.paymentStatus || "unpaid"
                                ] || paymentStatusColors.unpaid
                              }`}
                            >
                              {order.paymentStatus || "unpaid"}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      {isAdmin && (
                        <td className="p-3 flex items-center gap-3">
                          {/* Edit */}
                          <button
                            title="Edit order"
                            onClick={() =>
                              navigate(
                                `/order?edit=${encodeURIComponent(
                                  order.trackingCode || orderId,
                                )}`,
                              )
                            }
                            className="text-amber-600 hover:text-amber-800 p-2 rounded-md bg-amber-100 hover:bg-amber-200 transition"
                          >
                            <FaEdit />
                          </button>

                          {/* Delete */}
                          <button
                            title="Delete order"
                            onClick={() => openDeleteModal(orderId)}
                            className="text-red-600 hover:text-red-800 p-2 rounded-md bg-red-100 hover:bg-red-200 transition"
                          >
                            <FaTrash />
                          </button>

                          {/* NEW — Send Tracking SMS */}
                          <button
                            title="Send tracking SMS"
                            onClick={() => {
                              const smsUrl = `sms:${
                                order.phone
                              }?body=${encodeURIComponent(trackingMessage)}`;
                              window.location.href = smsUrl;
                            }}
                            className="text-blue-600 hover:text-blue-800 p-2 rounded-full bg-blue-100 hover:bg-blue-200 shadow-sm transition flex items-center justify-center"
                          >
                            <FaPaperPlane className="text-md" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Payment Proof Verification Modal */}
        {proofModalOrder && (
          <div className="fixed inset-0 flex items-center justify-center bg-black/60 backdrop-blur-xs z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden border border-gray-100">
              {/* Header */}
              <div className="p-4 bg-amber-500 text-white flex items-center justify-between">
                <div>
                  <h2 className="text-base font-black">
                    Payment Proof Verification
                  </h2>
                  <p className="text-xs opacity-90">
                    Order {proofModalOrder.trackingCode} • {proofModalOrder.customerName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setProofModalOrder(null)}
                  className="p-1 rounded-full hover:bg-white/20 transition cursor-pointer"
                >
                  <FaTimes className="text-lg" />
                </button>
              </div>

              {/* Body */}
              <div className="p-4 space-y-4 overflow-y-auto flex-1">
                {/* Screenshot Image Preview */}
                <div className="rounded-xl border border-gray-200 overflow-hidden bg-gray-900 flex items-center justify-center relative min-h-[200px] max-h-[300px]">
                  {proofModalOrder.paymentProofUrl ? (
                    <a
                      href={getReceiptUrl(proofModalOrder.paymentProofUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group relative block w-full h-full"
                    >
                      <img
                        src={getReceiptUrl(proofModalOrder.paymentProofUrl)}
                        alt="Payment Receipt"
                        className="w-full max-h-[300px] object-contain mx-auto"
                      />
                      <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-xs font-bold gap-1.5">
                        <FaExternalLinkAlt /> Open Full Resolution
                      </div>
                    </a>
                  ) : (
                    <div className="text-gray-400 text-xs p-8 text-center">
                      No screenshot image uploaded. Customer only reported reference code.
                    </div>
                  )}
                </div>

                {/* Parsed & Financial Breakdown */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
                    <span className="text-gray-500 block text-[11px] font-semibold">
                      Transaction Reference
                    </span>
                    <span className="font-mono font-bold text-gray-950 break-all text-sm">
                      {proofModalOrder.transactionRef || "None reported"}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
                    <span className="text-gray-500 block text-[11px] font-semibold">
                      Detected / Reported Amount
                    </span>
                    <span className="font-black text-gray-950 text-sm">
                      {proofModalOrder.amountPaid || 0} Birr
                    </span>
                  </div>
                </div>

                {/* Comparison with Order Total */}
                {(() => {
                  const targetTotal = Number(proofModalOrder.total || 0);
                  const reportedAmt = Number(proofModalOrder.amountPaid || 0);
                  const diff = targetTotal - reportedAmt;
                  const extraCents = Math.round(reportedAmt * 100) - Math.round(targetTotal * 100);
                  const extra = (extraCents / 100).toFixed(2);

                  if (extraCents === 0 && targetTotal > 0) {
                    return (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 font-semibold flex items-center gap-2">
                        <FaCheck className="text-emerald-600 shrink-0" />
                        <span>
                          Exact Match: Amount ({reportedAmt} Birr) covers total ({targetTotal} Birr).
                        </span>
                      </div>
                    );
                  }

                  if (extraCents > 0 && targetTotal > 0) {
                    const withinLimit = extraCents <= 5000;
                    return (
                      <div className={`p-3 rounded-xl border text-xs font-semibold space-y-1 ${withinLimit ? "bg-emerald-50 border-emerald-300 text-emerald-900" : "bg-purple-50 border-purple-300 text-purple-950"}`}>
                        <p className="font-bold">
                          {withinLimit ? `Receipt is ${extra} Birr over the total` : `Receipt is ${extra} Birr over the total, more than the 50 Birr allowed`}
                        </p>
                        <p>
                          Order Total: <strong>{targetTotal} Birr</strong> | Reported: <strong>{reportedAmt} Birr</strong>
                        </p>
                        <p>
                          {withinLimit
                            ? "Probably a tip, or a transfer fee included in the amount shown. Check the receipt. Approving credits the order total and notes the extra on the order."
                            : "The order may have been edited after paying. Check the receipt and whether a refund is due. Approving credits the order total and notes the extra on the order."}
                        </p>
                      </div>
                    );
                  }

                  if (reportedAmt > 0 && diff > 0) {
                    return (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 font-semibold space-y-1">
                        <div className="font-bold flex items-center gap-1.5 text-amber-950">
                          <span>⚠️ Underpayment Detected!</span>
                        </div>
                        <p>
                          Order Total: <strong>{targetTotal} Birr</strong> | Reported:{" "}
                          <strong>{reportedAmt} Birr</strong>
                        </p>
                        <p className="text-rose-700 font-bold">
                          Shortfall: {diff} Birr remaining unpaid.
                        </p>
                      </div>
                    );
                  }

                  return null;
                })()}

                {/* Partial Payment Amount Input if admin chooses to record custom partial amount */}
                <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 space-y-2">
                  <label className="block text-xs font-bold text-orange-950">
                    Record Custom Received Amount (for Partial Payment):
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="any"
                      value={partialAmountInput}
                      onChange={(e) => setPartialAmountInput(e.target.value)}
                      placeholder="e.g. 400"
                      className="flex-1 px-3 py-2 text-xs font-bold border border-orange-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const amt = Number(partialAmountInput);
                        if (isNaN(amt) || amt <= 0) {
                          showToast("Please enter a valid amount");
                          return;
                        }
                        const orderId = proofModalOrder._id || proofModalOrder.id;
                        updatePaymentStatus(orderId, "partially_paid", amt);
                        setProofModalOrder(null);
                      }}
                      className="px-3 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                    >
                      Save Partial
                    </button>
                  </div>
                </div>
              </div>

              {/* Action Buttons Footer */}
              <div className="p-4 bg-gray-50 border-t border-gray-200 flex flex-wrap gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const orderId = proofModalOrder._id || proofModalOrder.id;
                    updatePaymentStatus(orderId, "rejected", 0);
                    setProofModalOrder(null);
                  }}
                  className="px-3 py-2 bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-bold rounded-xl transition cursor-pointer flex items-center gap-1.5"
                >
                  <FaTimes />
                  <span>Reject Proof</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const orderId = proofModalOrder._id || proofModalOrder.id;
                    const fullTotal = Number(proofModalOrder.total || 0);
                    updatePaymentStatus(orderId, "paid", fullTotal);
                    setProofModalOrder(null);
                  }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition cursor-pointer flex items-center gap-1.5"
                >
                  <FaCheck />
                  <span>Approve Full Payment</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {bulkStatus && (
          <div className="fixed inset-0 flex items-center justify-center bg-black/50 z-50 p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="bulk-status-title"
              className="bg-white p-6 rounded-xl shadow-lg w-80 max-w-full text-center"
            >
              <h2 id="bulk-status-title" className="text-lg font-bold mb-3 text-gray-900">
                Change {bulkStatus.orderIds.length} order
                {bulkStatus.orderIds.length === 1 ? "" : "s"} to{" "}
                {bulkStatus.newStatus}?
              </h2>
              <p className="mb-6 text-sm text-gray-700">
                Each customer gets a notification.
                {bulkStatus.skippedCount > 0 &&
                  ` ${bulkStatus.skippedCount} listed order${
                    bulkStatus.skippedCount === 1 ? "" : "s"
                  } won't change (already finished or already ${bulkStatus.newStatus}).`}
              </p>
              <div className="flex justify-center gap-3">
                <button
                  type="button"
                  onClick={confirmBulkStatus}
                  className="bg-amber-800 text-white px-4 py-2 rounded-lg hover:bg-amber-900"
                >
                  Yes, change
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setBulkStatus(null)}
                  className="bg-gray-200 px-4 py-2 rounded-lg hover:bg-gray-300"
                >
                  Go back
                </button>
              </div>
            </div>
          </div>
        )}

        {deleteModalOpen && (
          <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-50 z-50">
            <div className="bg-white p-6 rounded-xl shadow-lg w-80 text-center">
              <h2 className="text-lg font-bold mb-4 text-red-600">
                Confirm Deletion
              </h2>
              <p className="mb-6">
                Are you sure you want to delete this order?
              </p>
              <div className="flex justify-center space-x-4">
                <button
                  onClick={confirmDelete}
                  className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700"
                >
                  Yes, Delete
                </button>
                <button
                  onClick={closeDeleteModal}
                  className="bg-gray-300 px-4 py-2 rounded-lg hover:bg-gray-400"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {orders.length > 0 && message && (
          <p className="mt-4 text-center text-gray-700 text-sm">{message}</p>
        )}
      </div>
      {/* Floating SMS Button */}
      {/* Toast */}
      {toast && (
        <div className="fixed bottom-20 right-6 z-50">
          <div className="bg-black bg-opacity-90 text-white px-4 py-2 rounded-lg shadow-lg max-w-xs">
            <div className="text-sm">{toast}</div>
          </div>
        </div>
      )}
      {/* Floating Broadcast / Push Notification Button */}
      {isAdmin && (
        <button
          onClick={openSmsModal}
          className="fixed bottom-6 right-6 bg-amber-500 hover:bg-amber-600 text-white p-4 rounded-full shadow-2xl z-50 flex items-center justify-center transition-transform hover:scale-110"
          title="Send Broadcast Push Notification"
        >
          <FaBullhorn className="text-xl" />
        </button>
      )}

      {/* Broadcast Notification Modal */}
      {isAdmin && smsModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-6 rounded-2xl w-full max-w-md shadow-2xl relative">
            <h2 className="text-xl font-bold mb-1 text-amber-700 flex items-center gap-2">
              <FaBullhorn className="text-amber-600" /> Send Broadcast Notification
            </h2>
            <p className="text-xs text-gray-500 mb-4">
              Sends an instant Firebase push notification to all subscribed customer devices and a live banner to online visitors.
            </p>

            <label className="block text-sm font-medium text-gray-700 mb-1">
              Title (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Special Discount Today! 🎉"
              value={smsTitle}
              onChange={(e) => setSmsTitle(e.target.value)}
              className="border border-gray-300 p-2.5 rounded-lg w-full mb-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
            />

            <label className="block text-sm font-medium text-gray-700 mb-1">
              Quick Promo Template (Optional)
            </label>
            <select
              value={smsDay}
              onChange={handleDayChange}
              className="border border-gray-300 p-2.5 rounded-lg w-full mb-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="">-- Choose a template or write custom --</option>
              {["Monday", "Tuesday", "Wednesday", "Thursday"].map((day) => (
                <option key={day} value={day}>
                  {day} Promo Template
                </option>
              ))}
            </select>

            <label className="block text-sm font-medium text-gray-700 mb-1">
              Notification Message <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={5}
              placeholder="Enter your announcement or promo message..."
              className="border border-gray-300 p-2.5 rounded-lg w-full mb-4 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              value={smsMessage}
              onChange={(e) => setSmsMessage(e.target.value)}
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closeSmsModal}
                disabled={smsSending}
                className="bg-gray-200 px-4 py-2 rounded-lg hover:bg-gray-300 text-gray-700 font-medium text-sm transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={sendBulkSMS}
                disabled={smsSending || !smsMessage.trim()}
                className="bg-amber-600 px-5 py-2 rounded-lg hover:bg-amber-700 text-white font-medium text-sm flex items-center gap-2 shadow transition disabled:opacity-50"
              >
                <FaPaperPlane className="text-xs" />
                {smsSending ? "Sending..." : "Send Broadcast"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
