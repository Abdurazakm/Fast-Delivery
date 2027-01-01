import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Megaphone,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  Settings,
  Trash2,
} from "lucide-react";
import dayjs from "dayjs";
import html2canvas from "html2canvas";
import API, { BACKEND_URL } from "../../api";
import Dialog from "../../components/Dialog";
import Navbar from "../../components/Navbar";
import { getSocket } from "../../socket";
import { formatPhone } from "../../utils/customerDetails";
import { describeOptions, getItemName, isSandwich } from "../../utils/orderItems";
import { formatBirr } from "../../utils/orderStatus";
import {
  getOrderStatus,
  getPaymentStatus,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
} from "../../utils/statusTones";
import Toast from "../Toast";
import "./dashboard.css";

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

/** What is special about an item: "no spice, extra ketchup". */
const getItemDetails = (item) =>
  describeOptions(item)
    .split(", ")
    .slice(isSandwich(item.foodType) ? 1 : 0) // The name says normal or special.
    .join(", ");

const isToday = (date) => date.isSame(dayjs(), "day");
const formatDay = (date) => (isToday(date) ? "Today" : date.format("ddd, MMM D"));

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
          "Some orders could not be loaded.",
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
        setMessage(`No orders ${isToday(date) ? "today" : `on ${formatDay(date)}`}`);
      }
    } catch (err) {
      console.error("Error fetching orders:", err);
      setMessage("Could not load the orders. Check your internet.");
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
      showToast("You can't change the status.", "error");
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

      return true;
    } catch (err) {
      console.error("Failed to update status:", err);
      showToast("The status was not changed. Try again.", "error");
      return false;
    }
  };

  const updatePaymentStatus = async (id, newPaymentStatus, amountPaid = null) => {
    if (!canManageStatus) {
      showToast("You can't change the payment.", "error");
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

      showToast(`Payment: ${getPaymentStatus(newPaymentStatus).label}`);
    } catch (err) {
      console.error("Failed to update payment status:", err);
      showToast("The payment was not changed. Try again.", "error");
    }
  };

  const changeStatus = async (order, id, status) => {
    if (await updateStatus(id, status)) {
      showToast(`${order.trackingCode}: ${getOrderStatus(status).label}`);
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
      showToast(`No orders to change to ${getOrderStatus(newStatus).label}.`, "error");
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
    const summary = `${changed} order${changed === 1 ? "" : "s"} changed to ${getOrderStatus(newStatus).label}`;
    if (failed) showToast(`${failed} failed, ${summary}`, "error");
    else showToast(summary);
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
      showToast("The order is deleted.");
      fetchOrders(selectedDate);
    } catch (err) {
      console.error("Failed to delete order:", err);
      showToast("The order was not deleted. Try again.", "error");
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
  const summaryNames = {};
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
        const status = getOrderStatus(order.status).label.toLowerCase();
        const paymentStatus = getPaymentStatus(
          order.paymentStatus || "unpaid",
        ).label.toLowerCase();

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
      summaryNames[key] = [
        getItemName(item),
        getItemDetails({
          ...item,
          Felafil: Boolean(item.Felafil),
          spices: Boolean(item.spices),
          ketchup: Boolean(item.ketchup),
        }),
      ]
        .filter(Boolean)
        .join(", ");
      totalPrice += item.lineTotal || qty * unitPrice;
    });
  });

  const totalertibPrice = totalPrice - profit;

  const buildSummaryMessage = () => {
    let msg = `አሳላሙ ዐለይኩም ወረህመቱላህ ወበረካቱ Mom,\n\n`;

    Object.keys(summary || {}).forEach((key) => {
      msg += `${summary[key]} — ${key}\n`;
    });

    return msg.trim();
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
      className="ui-input"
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

  const showToast = (text, type = "success") => setToast({ text, type });
  const closeToast = useCallback(() => setToast(null), []);

  const sendBulkSMS = async () => {
    if (!smsMessage.trim()) {
      showToast("Type a message first.", "error");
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
      showToast("The message is sent.");
      closeSmsModal();
      setSmsMessage("");
      setSmsTitle("");
    } catch (err) {
      console.error("Failed to send broadcast notification:", err);
      closeSmsModal(); // The dialog would hide the message; the text stays in it.
      showToast("The message was not sent. Try again.", "error");
    } finally {
      setSmsSending(false);
    }
  };


  const statusSelect = (order, orderId) => {
    const { label, tone } = getOrderStatus(order.status);
    if (!canManageStatus) return <span className={`ui-badge ${tone}`}>{label}</span>;
    return (
      <select
        value={order.status}
        onChange={(e) => changeStatus(order, orderId, e.target.value)}
        aria-label={`Status of ${order.trackingCode}`}
        className={`ui-select ${tone}`}
      >
        {ORDER_STATUSES.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    );
  };

  const paymentSelect = (order, orderId) => {
    const current =
      order.paymentStatus ||
      (order.paymentMethod === "cod" ? "pending_cash" : "unpaid");
    const { label, tone } = getPaymentStatus(current);
    if (!canManageStatus) return <span className={`ui-badge ${tone}`}>{label}</span>;
    return (
      <select
        value={current}
        onChange={(e) => updatePaymentStatus(orderId, e.target.value)}
        aria-label={`Payment of ${order.trackingCode}`}
        className={`ui-select ${tone}`}
      >
        {PAYMENT_STATUSES.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    );
  };

  const openSms = (phone, text) => {
    window.location.href = `sms:${phone}?body=${encodeURIComponent(text)}`;
  };
  const copyText = (text, done) => {
    navigator.clipboard.writeText(text);
    showToast(done);
  };

  const canAddOrders = isAdmin || isEmploy;
  const summaryKeys = Object.keys(summary);

  return (
    <div className="ui-page">
      {toast && (
        <Toast message={toast.text} type={toast.type} onClose={closeToast} />
      )}
      <Navbar user={user} />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-8 pb-28 sm:pb-16 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="ui-title mr-auto">Dashboard</h1>
          {canAddOrders && (
            <Link to="/order" className="ui-button">
              <Plus aria-hidden="true" />
              Add order
            </Link>
          )}
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={openSmsModal}
                className="ui-button is-white max-sm:flex-1 max-sm:order-1"
              >
                <Megaphone aria-hidden="true" />
                Message all
              </button>
              <Link
                to="/availability"
                className="ui-button is-white max-sm:flex-1 max-sm:order-1"
              >
                <Settings aria-hidden="true" />
                Settings
              </Link>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={prevDay}
            className="ui-icon-button is-white"
            aria-label="Day before"
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <b className="min-w-20 sm:min-w-28 text-center">{formatDay(selectedDate)}</b>
          <button
            type="button"
            onClick={nextDay}
            disabled={isToday(selectedDate)}
            className="ui-icon-button is-white"
            aria-label="Day after"
          >
            <ChevronRight aria-hidden="true" />
          </button>
          {(isAdmin || isSupleyer) && searchableOrders.length > 0 && (
            <button
              type="button"
              onClick={downloadSummaryReport}
              className="ui-button is-white px-3.5 ml-auto"
            >
              <Download aria-hidden="true" />
              Report
            </button>
          )}
        </div>

        {/* Suppliers see only the summary, so the food filter is all they need. */}
        {orders.length > 0 && isSupleyer && (
          <div className="sm:max-w-60">{foodFilter}</div>
        )}
        {orders.length > 0 && !isSupleyer && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <input
              type="search"
              value={trackingSearch}
              onChange={(e) => setTrackingSearch(e.target.value)}
              placeholder="Name, phone or code"
              aria-label="Search orders"
              className="ui-input max-lg:col-span-2"
            />
            <select
              value={selectedLocation}
              onChange={(e) => setSelectedLocation(e.target.value)}
              aria-label="Filter by block"
              className="ui-input"
            >
              {uniqueLocations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc === "All" ? "All blocks" : loc}
                </option>
              ))}
            </select>
            {isAdmin && foodFilter}
            {canManageStatus && (
              <select
                onChange={(e) => requestBulkStatus(e.target.value)}
                aria-label="Change status of all listed orders"
                value=""
                className={`ui-input ${isAdmin ? "max-lg:col-span-2" : ""}`}
              >
                <option value="" disabled>
                  Change all
                </option>
                {ORDER_STATUSES.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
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
          background: "#ffffff",
          border: "1px solid #e3d5c5",
          color: "#2b1408",
          fontFamily: "sans-serif",
        }}
      >
        <h1
          style={{
            fontSize: "22px",
            fontWeight: "700",
            marginBottom: "12px",
            color: "#2b1408",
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
          <thead style={{ backgroundColor: "#ffefd6" }}>
            <tr>
              <th style={{ border: "1px solid #e3d5c5", padding: "4px" }}>
                Item Type
              </th>
              <th style={{ border: "1px solid #e3d5c5", padding: "4px" }}>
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
                  <td style={{ border: "1px solid #e3d5c5", padding: "4px" }}>
                    {name}
                  </td>
                  <td style={{ border: "1px solid #e3d5c5", padding: "4px" }}>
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

        {orders.length > 0 && message && (
          <p role="alert" className="ui-notice is-bad">
            {message}
          </p>
        )}

        {selectedFood !== "All" && orders.length > 0 && filteredOrders.length === 0 && (
          <p className="text-center text-muted">
            No {FOOD_NAMES[selectedFood]} ordered on this day
            {selectedLocation !== "All" && ` for ${selectedLocation}`}.
          </p>
        )}

        {searchableOrders.length > 0 && (
          <section className="ui-card p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 min-h-11">
              <h2 className="ui-heading flex-1">
                Order summary
                {filterLabel !== "All" && ` · ${filterLabel}`}
              </h2>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => openSms("+251974149999", buildSummaryMessage())}
                  className="ui-icon-button"
                  title="Send summary SMS"
                  aria-label="Send summary SMS"
                >
                  <MessageSquare aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {summaryKeys.map((key) => (
                <label
                  key={key}
                  className="flex items-center gap-3 min-h-12 px-3.5 py-2 rounded-small bg-page font-semibold leading-snug"
                >
                  <input
                    type="checkbox"
                    checked={checkedItems[key] || false}
                    onChange={() => toggleCheckbox(key)}
                    className="w-5 h-5 shrink-0 accent-main"
                  />
                  <span className={checkedItems[key] ? "line-through text-muted" : ""}>
                    {summary[key]} × {summaryNames[key]}
                  </span>
                </label>
              ))}
            </div>
            {isAdmin && (
              <dl className="grid grid-cols-3 gap-2 pt-3 border-t border-line">
                {[
                  ["Food cost", totalertibPrice],
                  ["Sales", totalPrice],
                  ["Profit", profit],
                ].map(([name, amount]) => (
                  <div key={name}>
                    <dt className="text-muted">{name}</dt>
                    <dd className="font-extrabold">{formatBirr(amount)} Birr</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}

        {isSupleyer ? null : loading ? (
          <p className="py-8 text-center font-semibold text-muted">Loading orders…</p>
        ) : searchableOrders.length === 0 ? (
          <p className="py-8 text-center font-semibold text-muted">
            {normalizedSearch && filteredOrders.length > 0
              ? "No orders match your search."
              : orders.length === 0 && message}
          </p>
        ) : (
          <table className="orders-table">
            <thead>
              <tr>
                {["Order", "Food", "Total", "Status", "Payment", ""].map((name) => (
                  <th key={name}>{name || <span className="sr-only">Actions</span>}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {searchableOrders.map((order, idx) => {
                const orderId = order._id || order.id;
                // Ids of online and manual orders can be the same.
                const orderKey = `${order.source || "o"}-${orderId || idx}`;

                // What the SMS says, by the state of the order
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

                const owed = displayedTotal - (Number(order.amountPaid) || 0);
                // Extra on an approved receipt: a tip or a transfer fee
                const extras = (
                  Array.isArray(order.statusHistory) ? order.statusHistory : []
                ).filter((entry) => entry?.type === "payment_extra");
                const extraCents = extras.reduce(
                  (sum, entry) => sum + Math.round((Number(entry.amount) || 0) * 100),
                  0,
                );

                return (
                  <tr key={orderKey}>
                    <td>
                      <span className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/track/${order.trackingCode}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center min-h-10 font-extrabold whitespace-nowrap underline underline-offset-4"
                          title="Open tracking page"
                        >
                          {order.trackingCode}
                        </a>
                        {order.source === "manual" && (
                          <span className="ui-badge">Manual</span>
                        )}
                      </span>
                      <span className="block font-semibold">{order.customerName}</span>
                      <a
                        href={`tel:${order.phone}`}
                        className="inline-flex items-center gap-1.5 min-h-10 font-semibold whitespace-nowrap"
                      >
                        <Phone className="w-4 h-4" aria-hidden="true" />
                        {formatPhone(order.phone) || order.phone}
                      </a>
                      <small className="block">{order.location}</small>
                    </td>

                    <td>
                      <ul className="space-y-1.5">
                        {(order.items || []).map((item, index) => {
                          const details = getItemDetails(item);
                          return (
                            <li key={index} className="font-semibold leading-snug">
                              {item.quantity} × {getItemName(item)}
                              {details && <small className="block">{details}</small>}
                            </li>
                          );
                        })}
                      </ul>
                    </td>

                    <td className="font-extrabold whitespace-nowrap">
                      <span className="inline-flex items-center min-h-10">
                        {displayedTotal} Birr
                      </span>
                    </td>

                    <td>
                      <div className="flex items-center justify-between gap-3">
                        <small className="lg:hidden">Status</small>
                        {statusSelect(order, orderId)}
                      </div>
                    </td>

                    <td className="space-y-2">
                      <div className="flex items-center justify-between gap-x-3 gap-y-1 lg:flex-col-reverse lg:items-start">
                        <small>
                          {order.paymentMethod === "cod" ? "Cash" : "Transfer"}
                        </small>
                        {paymentSelect(order, orderId)}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 max-lg:justify-end empty:hidden">
                        {order.paymentStatus === "partially_paid" && owed > 0 && (
                          <span className="ui-badge is-bad">
                            Owes {formatBirr(owed)} Birr
                          </span>
                        )}
                        {order.paymentStatus === "paid" && extraCents > 0 && (
                          <span
                            className="ui-badge is-good"
                            title={extras.map((entry) => entry.note).filter(Boolean).join(" ")}
                          >
                            + {formatBirr(extraCents / 100)} Birr extra on receipt
                          </span>
                        )}
                        {order.paymentStatus === "paid" && owed < 0 && (
                          <span className="ui-badge is-info">
                            Give back {formatBirr(-owed)} Birr
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 max-lg:justify-end">
                        {(order.paymentProofUrl ||
                          ["verifying", "partially_paid"].includes(order.paymentStatus)) && (
                          <button
                            type="button"
                            onClick={() => {
                              setProofModalOrder(order);
                              setPartialAmountInput(
                                String(order.amountPaid || displayedTotal),
                              );
                            }}
                            className="ui-button px-3.5"
                          >
                            <ReceiptText aria-hidden="true" />
                            See receipt
                          </button>
                        )}
                        {canManageStatus && (
                          <>
                            {order.paymentMethod === "cod" &&
                              order.paymentStatus !== "paid" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updatePaymentStatus(orderId, "paid", displayedTotal)
                                  }
                                  className="ui-button px-3.5"
                                >
                                  Cash received
                                </button>
                              )}
                            <button
                              type="button"
                              onClick={() => openSms(order.phone, paymentMessage)}
                              className="ui-icon-button"
                              title="Send payment SMS"
                              aria-label="Send payment SMS"
                            >
                              <MessageSquare aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                copyText(paymentMessage, "Payment message copied.")
                              }
                              className="ui-icon-button"
                              title="Copy payment message"
                              aria-label="Copy payment message"
                            >
                              <Copy aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>

                    <td>
                      <div className="flex items-center gap-2 max-lg:pt-3.5 max-lg:border-t border-line">
                        <small className="flex-1 lg:hidden">Order</small>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(
                                `/order?edit=${encodeURIComponent(
                                  order.trackingCode || orderId,
                                )}`,
                              )
                            }
                            className="ui-icon-button"
                            title="Edit order"
                            aria-label="Edit order"
                          >
                            <Pencil aria-hidden="true" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => openSms(order.phone, trackingMessage)}
                            className="ui-icon-button"
                            title="Send tracking SMS"
                            aria-label="Send tracking SMS"
                          >
                            <MessageSquare aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            copyText(trackingMessage, "Tracking message copied.")
                          }
                          className="ui-icon-button"
                          title="Copy tracking message"
                          aria-label="Copy tracking message"
                        >
                          <Copy aria-hidden="true" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => openDeleteModal(orderId)}
                            className="ui-icon-button is-red"
                            title="Delete order"
                            aria-label="Delete order"
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </main>

      {proofModalOrder && (
        <ReceiptDialog
          order={proofModalOrder}
          photo={getReceiptUrl(proofModalOrder.paymentProofUrl)}
          amount={partialAmountInput}
          onAmountChange={setPartialAmountInput}
          onDecide={(status, amount) => {
            updatePaymentStatus(
              proofModalOrder._id || proofModalOrder.id,
              status,
              amount,
            );
            setProofModalOrder(null);
          }}
          onClose={() => setProofModalOrder(null)}
        />
      )}

      {bulkStatus && (
        <Dialog
          title={`Change ${bulkStatus.orderIds.length} order${
            bulkStatus.orderIds.length === 1 ? "" : "s"
          } to ${getOrderStatus(bulkStatus.newStatus).label}?`}
          onClose={() => setBulkStatus(null)}
        >
          <p>
            Each customer gets a notification.
            {bulkStatus.skippedCount > 0 &&
              ` ${bulkStatus.skippedCount} listed order${
                bulkStatus.skippedCount === 1 ? "" : "s"
              } won't change (already finished or already ${
                getOrderStatus(bulkStatus.newStatus).label
              }).`}
          </p>
          <button type="button" onClick={confirmBulkStatus} className="ui-main-button">
            Yes, change
          </button>
          <button
            type="button"
            onClick={() => setBulkStatus(null)}
            className="ui-text-button"
          >
            Go back
          </button>
        </Dialog>
      )}

      {deleteModalOpen && (
        <Dialog title="Delete this order?" onClose={closeDeleteModal}>
          <p>You can't bring it back.</p>
          <button type="button" onClick={closeDeleteModal} className="ui-main-button">
            Keep the order
          </button>
          <button
            type="button"
            onClick={confirmDelete}
            className="ui-text-button is-red"
          >
            Delete order
          </button>
        </Dialog>
      )}

      {isAdmin && smsModalOpen && (
        <Dialog title="Message all customers" isWide onClose={closeSmsModal}>
          <p>Every customer with alerts on gets this.</p>
          <div className="space-y-4">
            <label className="ui-field">
              Title
              <input
                type="text"
                placeholder="Optional"
                value={smsTitle}
                onChange={(e) => setSmsTitle(e.target.value)}
                className="ui-input"
              />
            </label>
            <label className="ui-field">
              Ready message
              <select value={smsDay} onChange={handleDayChange} className="ui-input">
                <option value="">Write my own</option>
                {Object.keys(promoMessages).map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>
            </label>
            <label className="ui-field">
              Message
              <textarea
                rows={5}
                value={smsMessage}
                onChange={(e) => setSmsMessage(e.target.value)}
                className="ui-input"
              />
            </label>
            <button
              type="button"
              onClick={sendBulkSMS}
              disabled={smsSending || !smsMessage.trim()}
              className="ui-main-button"
            >
              {smsSending ? "Sending…" : "Send to all"}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** The photo or number a customer sent, beside what the order costs. */
function ReceiptDialog({ order, photo, amount, onAmountChange, onDecide, onClose }) {
  const total = Number(order.total || 0);
  const reported = Number(order.amountPaid || 0);
  const extraCents = Math.round(reported * 100) - Math.round(total * 100);
  const extra = (extraCents / 100).toFixed(2);

  return (
    <Dialog title="Check the receipt" isWide onClose={onClose}>
      <p>
        {order.trackingCode} • {order.customerName}
      </p>
      <div className="space-y-4">
        {photo ? (
          <a href={photo} target="_blank" rel="noopener noreferrer" title="Open the photo">
            <img
              src={photo}
              alt="Receipt"
              className="w-full max-h-72 rounded-small bg-page object-contain"
            />
          </a>
        ) : (
          <p className="ui-notice">No photo, only the transaction number.</p>
        )}

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {[
            ["Transaction number", order.transactionRef || "None"],
            ["On the receipt", `${formatBirr(reported)} Birr`],
            ["Order total", `${formatBirr(total)} Birr`],
          ].map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted">{name}</dt>
              <dd className="font-bold text-right break-all">{value}</dd>
            </div>
          ))}
        </dl>

        {total > 0 && extraCents === 0 && (
          <p className="ui-notice is-good">The amount is right.</p>
        )}
        {total > 0 && extraCents > 0 && (
          <div className={`ui-notice ${extraCents <= 5000 ? "is-good" : "is-info"}`}>
            <b>
              {extraCents <= 5000
                ? `Receipt is ${extra} Birr over the total`
                : `Receipt is ${extra} Birr over the total, more than the 50 Birr allowed`}
            </b>
            <p>
              {extraCents <= 5000
                ? "Probably a tip, or a transfer fee included in the amount shown. Check the receipt. Approving credits the order total and notes the extra on the order."
                : "The order may have been edited after paying. Check the receipt and whether a refund is due. Approving credits the order total and notes the extra on the order."}
            </p>
          </div>
        )}
        {reported > 0 && extraCents < 0 && (
          <p className="ui-notice is-bad">
            {formatBirr(-extraCents / 100)} Birr is missing.
          </p>
        )}

        <button
          type="button"
          onClick={() => onDecide("paid", total)}
          className="ui-main-button"
        >
          Approve full payment
        </button>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onDecide("partially_paid", Number(amount));
          }}
          className="flex items-end gap-2"
        >
          <label className="ui-field flex-1">
            Or only part of it (Birr)
            <input
              type="number"
              inputMode="decimal"
              step="any"
              min="0.01"
              required
              value={amount}
              onChange={(e) => onAmountChange(e.target.value)}
              className="ui-input"
            />
          </label>
          <button type="submit" className="ui-button is-soft min-h-13">
            Save part
          </button>
        </form>
        <button
          type="button"
          onClick={() => onDecide("rejected", 0)}
          className="ui-text-button is-red m-0"
        >
          Refuse receipt
        </button>
      </div>
    </Dialog>
  );
}
