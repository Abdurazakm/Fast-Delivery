import "../order.css";
import OrderWizard from "../components/order/wizard/OrderWizard";
import ExistingOrderDialog from "../components/order/wizard/ExistingOrderDialog";
import OrderPlacedDialog from "../components/order/wizard/OrderPlacedDialog";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import API from "../api";
import { getSocket } from "../socket";
import Navbar from "../components/Navbar";
import OrdersMenuWaitingCard from "../components/OrdersMenuWaitingCard";
import {
  addToItems,
  DEFAULT_CUSTOMER_NAME,
  DEFAULT_ITEM_AVAILABILITY,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
  getItemUnitPrice,
  toItem,
} from "../utils/orderItems";
import { toBlockAddress, toServerPhone } from "../utils/customerDetails";
import { getDeliveryWindow } from "../utils/deliveryTime";
import { getOrderCodes, rememberOrderCode } from "../utils/orderCodes";
import { clearBasket, readBasket, saveBasket } from "../utils/basket";
import { getKnownPricing, keepPricing } from "../utils/usePricing";

const readSaved = (storage, key) => {
  try {
    return JSON.parse(storage.getItem(key)) || null;
  } catch {
    return null;
  }
};

/** Block and phone from the account, or else from the last order here. */
const getSavedCustomer = (account) => {
  const lastOrder = readSaved(localStorage, "ertib_last_order");
  const guest = account ? null : readSaved(localStorage, "ertib_guest_delivery");
  return {
    customerName: account?.name || guest?.customerName || "",
    phone: account?.phone || guest?.phone || lastOrder?.phone || "",
    location: toBlockAddress(
      account?.location ||
        account?.block ||
        guest?.location ||
        lastOrder?.location,
    ),
  };
};

/** Opening another order, or a new one, starts the page fresh. */
export default function Order({ user, availability }) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const editCode = params.get("edit");
  return (
    <OrderPage
      key={editCode || "new"}
      user={user}
      availability={availability}
      editCode={editCode}
      addsBasket={params.get("add") === "basket"}
      opensBasket={params.has("again")}
      staffFood={location.state?.staffFood}
    />
  );
}

function OrderPage({
  user: propUser,
  availability, // what the app already knows; asked again below
  editCode: requestedEditCode,
  addsBasket: wantsBasket,
  opensBasket,
  staffFood, // what staff picked before they found the order already open
}) {
  const [placedOrder, setPlacedOrder] = useState(null);
  const [user, setUser] = useState(null);

  const getStoredTokenRole = () => {
    if (typeof window === "undefined") return "";
    try {
      const token = localStorage.getItem("token");
      if (!token) return "";
      const parts = token.split(".");
      if (parts.length >= 2) {
        const decoded = JSON.parse(atob(parts[1]));
        return (decoded?.role || "").toLowerCase();
      }
    } catch {}
    return "";
  };

  const storedRole = (
    typeof window !== "undefined" ? localStorage.getItem("role") || "" : ""
  ).toLowerCase();
  const effectiveUser = user || propUser;
  const userRole = (
    effectiveUser?.role ||
    storedRole ||
    getStoredTokenRole() ||
    ""
  ).toLowerCase();
  const isUserAdmin = ["admin", "employ", "employee", "supleyer"].includes(
    userRole,
  );
  const isEmployee = ["employ", "employee"].includes(userRole);
  const editCode = isEmployee ? null : requestedEditCode;
  const editMode = Boolean(editCode);
  // The food to add to the order being changed. Staff have no saved basket, so
  // theirs comes along with the link and is gone after a refresh.
  const [addedFood] = useState(() => {
    if (!editMode || !wantsBasket) return [];
    return isUserAdmin ? staffFood || [] : readBasket();
  });
  const addsBasket = addedFood.length > 0;
  const [customer, setCustomer] = useState(() => {
    const isSignedIn = Boolean(localStorage.getItem("token"));
    if (isUserAdmin || editMode || (isSignedIn && !propUser)) {
      return { customerName: "", phone: "", location: "" };
    }
    return getSavedCustomer(isSignedIn ? propUser : null);
  });
  // Wait for the account, so we never ask for a block it already has.
  const [isProfileReady, setIsProfileReady] = useState(
    () => !localStorage.getItem("token") || Boolean(propUser),
  );
  // A food photo tapped on Home or Menu: ?food=wrap
  const [firstFood] = useState(() => {
    const foodType = new URLSearchParams(window.location.search).get("food");
    return FOOD_TYPES.includes(foodType) ? foodType : null;
  });
  const [items, setItems] = useState(() => {
    if (isUserAdmin || editMode) return [];
    return readBasket();
  });

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [pricing, setPricing] = useState(getKnownPricing);
  // Coming from another page, the food can be shown while we ask again.
  const [isMenuKnown] = useState(() => Boolean(pricing && availability));
  const [loadingPricing, setLoadingPricing] = useState(!isMenuKnown);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [itemAvailability, setItemAvailability] = useState(() => ({
    ...DEFAULT_ITEM_AVAILABILITY,
    ...availability?.itemAvailability,
  }));
  const [cutoffTime, setCutoffTime] = useState(availability?.cutoffTime);
  // null | "loading" | "failed"
  const [editLoad, setEditLoad] = useState(editMode ? "loading" : null);
  const [editRefusal, setEditRefusal] = useState(null); // the server's reason
  const [duplicateOrderHint, setDuplicateOrderHint] = useState(null);
  const [phoneHasOrder, setPhoneHasOrder] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("cod"); // default to COD for campus convenience
  const [lastOrderPreset] = useState(() =>
    readSaved(localStorage, "ertib_last_order"),
  );

  const navigate = useNavigate();

  useEffect(() => {
    const fetchUser = async () => {
      const token = localStorage.getItem("token");
      if (!token) return;
      try {
        const res = await API.get("/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const role = (res.data?.role || "").toLowerCase();
        if (role) {
          try {
            localStorage.setItem("role", role);
          } catch {}
        }
        const isAdminOrStaff =
          role === "admin" ||
          role === "employ" ||
          role === "employee" ||
          role === "supleyer";
        setUser(res.data);
        // Staff order for a customer, and an order being changed brings its own
        // name, phone and place.
        if (!isAdminOrStaff && !editMode) {
          // Fill only what is missing: they may have picked a block already.
          const saved = getSavedCustomer(res.data);
          setCustomer((prev) => ({
            customerName: prev.customerName || saved.customerName,
            phone: prev.phone || saved.phone,
            location: prev.location || saved.location,
          }));
        }
      } catch (err) {
        console.error("Failed to load user:", err);
        if (isUserAdmin || editMode) return;
        const saved = getSavedCustomer(null);
        setCustomer((prev) => ({
          customerName: prev.customerName || saved.customerName,
          phone: prev.phone || saved.phone,
          location: prev.location || saved.location,
        }));
      } finally {
        setIsProfileReady(true);
      }
    };
    fetchUser();
  }, [editMode, isUserAdmin]);

  // Keep a customer's basket if they look at another page and come back.
  useEffect(() => {
    if (isUserAdmin || editMode) return;
    try {
      saveBasket(items);
    } catch (err) {
      console.warn("Could not save the basket:", err);
    }
  }, [items, isUserAdmin, editMode]);

  useEffect(() => {
    let isMounted = true;
    setLoadingPricing(!isMenuKnown);
    const fetchAvailabilityAndPricing = async () => {
      try {
        const [availRes, pricingRes] = await Promise.all([
          API.get("/availability"),
          API.get("/orders/pricing"),
        ]);

        if (isMounted) {
          setCutoffTime(availRes.data?.cutoffTime);
          if (availRes.data?.itemAvailability) {
            const avail = availRes.data.itemAvailability;
            setItemAvailability({
              ...DEFAULT_ITEM_AVAILABILITY,
              ...avail,
            });
          }

          if (pricingRes.data) {
            setPricing(keepPricing(pricingRes.data));
          }
          setLoadingPricing(false);
        }
      } catch (err) {
        console.error("Failed to load availability/pricing:", err);
        if (isMounted) setLoadingPricing(false);
      }
    };

    fetchAvailabilityAndPricing();

    const socket = getSocket();
    const handleAvailabilityUpdated = (payload) => {
      if (!payload?.itemAvailability || !isMounted) return;
      setCutoffTime(payload.cutoffTime);
      const avail = payload.itemAvailability;
      setItemAvailability({
        ...DEFAULT_ITEM_AVAILABILITY,
        ...avail,
      });
    };

    const handlePricingUpdated = (payload) => {
      if (!payload || !isMounted) return;
      setPricing(keepPricing(payload));
    };

    socket.on("availability:updated", handleAvailabilityUpdated);
    socket.on("pricing:updated", handlePricingUpdated);

    return () => {
      isMounted = false;
      socket.off("availability:updated", handleAvailabilityUpdated);
      socket.off("pricing:updated", handlePricingUpdated);
    };
  }, [loadAttempt, isMenuKnown]);

  // Load the order being changed
  useEffect(() => {
    if (!editCode) return;
    let stopped = false;
    setEditLoad("loading");

    const fetchOrderForEdit = async () => {
      try {
        const res = await API.get(`/orders/track/${editCode}/edit`);
        if (stopped) return;
        const order = res.data;

        setCustomer({
          customerName: order.customerName || "",
          phone: order.phone || "",
          location: toBlockAddress(order.location),
        });

        if (order.paymentMethod) {
          setPaymentMethod(order.paymentMethod);
        }

        if (order.items && order.items.length > 0) {
          const orderItems = order.items.map(toItem);
          setItems(
            addedFood.reduce((rows, item) => addToItems(rows, item), orderItems),
          );
        }
        setEditLoad(null);
      } catch (err) {
        if (stopped) return;
        console.error("Failed to fetch order for edit:", err);
        const { status, data } = err.response || {};
        setEditRefusal(
          status < 500 && data?.message
            ? { message: data.message, canSeeOrder: status === 409 }
            : null,
        );
        setEditLoad("failed");
      }
    };

    fetchOrderForEdit();
    return () => {
      stopped = true;
    };
  }, [editCode, addedFood, loadAttempt]);

  // The step-by-step screens send only what changed: a place or a phone.
  const updateCustomer = (details) => {
    const next = { ...customer, ...details };
    setCustomer(next);
    if (localStorage.getItem("token")) return;
    try {
      localStorage.setItem("ertib_guest_delivery", JSON.stringify(next));
    } catch (err) {
      console.warn("Could not save the delivery details:", err);
    }
  };

  const handleConfirmOrder = async ({ forceCreateDuplicate = false } = {}) => {
    if (!isUserAdmin) {
      const unavailableFoodTypes = Array.from(
        new Set(
          items
            .map((item) => item.foodType || "ertib")
            .filter((foodType) => itemAvailability[foodType] === false),
        ),
      );

      if (unavailableFoodTypes.length) {
        setMessage(
          `These items are unavailable: ${unavailableFoodTypes
            .map((foodType) => FOOD_TYPE_LABELS[foodType] || foodType)
            .join(", ")}.`,
        );
        return;
      }
    }

    setLoading(true);
    setMessage("");
    setDuplicateOrderHint(null);

    const itemList = items.map((item) => {
      const sanitized = {
        ...item,
        quantity: Number(item.quantity) || 1,
      };
      const unitPrice = getItemUnitPrice(sanitized, pricing);
      const lineTotal = unitPrice * sanitized.quantity;
      return { ...sanitized, unitPrice, lineTotal };
    });

    const total = itemList.reduce((sum, i) => sum + i.lineTotal, 0);
    const fcmToken = localStorage.getItem("fcm_token");
    const effectiveCustomerName =
      (customer.customerName || "").trim() || DEFAULT_CUSTOMER_NAME;

    const payload = {
      ...customer,
      customerName: effectiveCustomerName,
      // The server tidies the phone of a new order, but not of a changed one.
      ...(editMode
        ? { phone: toServerPhone(customer.phone) }
        : { knownTrackingCodes: getOrderCodes() }),
      items: itemList,
      total,
      paymentMethod,
      changeRequested: "exact",
      ...(fcmToken ? { fcmToken } : {}),
      ...(forceCreateDuplicate ? { forceCreateDuplicate: true } : {}),
    };

    try {
      if (editMode && editCode) {
        const token = localStorage.getItem("token");
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await API.put(`/orders/track/${editCode}`, payload, {
          headers,
        });
        const updated = res.data.order || res.data;
        if (!isUserAdmin) clearBasket();

        const targetUrl =
          updated.paymentStatus === "partially_paid" ||
          updated.paymentStatus === "unpaid"
            ? `/track/${encodeURIComponent(updated.trackingCode || editCode)}#payment-card`
            : `/track/${encodeURIComponent(updated.trackingCode || editCode)}`;
        navigate(targetUrl, { replace: true, state: { isChanged: true } });
      } else {
        const token = localStorage.getItem("token");
        const tokenRole = getStoredTokenRole();
        const effectiveUser = user || propUser;
        const currentRole = (
          effectiveUser?.role ||
          storedRole ||
          tokenRole ||
          ""
        ).toLowerCase();
        const isStaffUser =
          isUserAdmin ||
          ["admin", "employ", "employee", "supleyer"].includes(currentRole);

        let endpoint = "/orders";
        const headers = {};

        if (isStaffUser && token) {
          endpoint = "/orders/manual";
          headers.Authorization = `Bearer ${token}`;
        }

        const res = await API.post(endpoint, payload, { headers });
        const orderData = res.data.order || res.data;

        if (!orderData?.trackingCode) {
          throw new Error("Tracking code not returned by server.");
        }

        const finalTrackingCode = orderData.trackingCode;
        const finalPhone = orderData.phone || customer.phone;

        // Only save to localStorage and join socket rooms for regular customer devices
        if (!isStaffUser) {
          clearBasket();
          rememberOrderCode(finalTrackingCode);
          if (!user) {
            try {
              localStorage.setItem(
                "ertib_guest_delivery",
                JSON.stringify({
                  customerName: customer.customerName,
                  phone: finalPhone,
                  location: customer.location,
                }),
              );
            } catch {}
          }

          try {
            localStorage.setItem(
              "ertib_last_order",
              JSON.stringify({
                items,
                customerName: customer.customerName,
                phone: finalPhone,
                location: customer.location,
                paymentMethod,
              }),
            );
          } catch {}

          const socket = getSocket();
          if (socket) {
            socket.emit("join-order", finalTrackingCode);
          }
        }

        const isAdminOrder =
          isStaffUser ||
          endpoint === "/orders/manual" ||
          Boolean(orderData?.createdByAdmin) ||
          orderData?.source === "manual";

        if (isAdminOrder) {
          setPlacedOrder({
            orderId: orderData.id,
            trackingCode: finalTrackingCode,
            trackingLink: orderData.trackUrl,
            createdByAdmin: true,
            customerPhone: finalPhone,
            customerName: effectiveCustomerName,
            customerLocation: customer.location || orderData.location,
            paymentStatus: orderData.paymentStatus,
            paymentMethod,
            total: orderData.total ?? total,
          });
        } else {
          // Regular customer: immediately transition to live tracking page!
          const targetUrl =
            paymentMethod === "online"
              ? `/track/${encodeURIComponent(finalTrackingCode)}#payment-card`
              : `/track/${encodeURIComponent(finalTrackingCode)}`;
          navigate(targetUrl, {
            replace: true,
          });
          return;
        }
      }
    } catch (err) {
      console.error("Order failed:", err);
      const duplicatePayload = err.response?.data;
      if (
        err.response?.status === 409 &&
        duplicatePayload?.code === "EXISTING_PHONE_ORDER"
      ) {
        setDuplicateOrderHint(duplicatePayload.existingOrder || null);
        setMessage("");
      } else if (duplicatePayload?.code === "PHONE_HAS_ORDER") {
        setPhoneHasOrder(true);
      } else if (err.isAxiosError && !err.response) {
        setMessage("No connection. Check your internet and try again.");
      } else if (err.response?.status >= 500) {
        setMessage("Something went wrong on our side. Please try again.");
      } else {
        setMessage(
          err.response?.data?.message ||
            err.message ||
            "Failed to place order. Try again.",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const startNextOrder = () => {
    setPlacedOrder(null);
    setCustomer({ customerName: "", phone: "", location: "" });
    setItems([]);
    setPaymentMethod("cod");
    setMessage("");
    navigate("/order", { replace: true }); // To the first step.
  };

  const usualItems = editMode || isUserAdmin
    ? []
    : (lastOrderPreset?.items || [])
        .filter((item) => FOOD_TYPES.includes(item?.foodType))
        .map(toItem);

  const loadUsual = () => {
    const details = {
      customerName: lastOrderPreset.customerName || customer.customerName,
      phone: lastOrderPreset.phone || customer.phone,
      location: toBlockAddress(lastOrderPreset.location) || customer.location,
    };
    setItems(
      usualItems
        .filter((item) => itemAvailability[item.foodType] !== false)
        .map((item) => ({ ...item })),
    );
    setCustomer(details);
    if (lastOrderPreset.paymentMethod) {
      setPaymentMethod(lastOrderPreset.paymentMethod);
    }
    return details;
  };

  const openExistingOrder = (path, state) => {
    setDuplicateOrderHint(null);
    navigate(`${path}${encodeURIComponent(duplicateOrderHint.trackingCode)}`, {
      state,
    });
  };

  const isLoading =
    loadingPricing || !isProfileReady || editLoad === "loading";
  const hasFailed = !pricing || editLoad === "failed";

  return (
    <div className="order-page min-h-screen">
      <Navbar user={user || propUser} />
      <main>
        {isLoading ? (
          <div className="max-w-xl mx-auto p-4">
            <OrdersMenuWaitingCard />
          </div>
        ) : hasFailed ? (
          <div className="ui-card max-w-sm mx-4 sm:mx-auto mt-6 p-6 text-center" role="alert">
            <h1 className="ui-title">
              {editLoad === "failed"
                ? "Could not open this order"
                : "Could not load the menu"}
            </h1>
            <p className="mt-2 mb-5 text-muted">
              {(editLoad === "failed" && editRefusal?.message) ||
                "Check your internet connection."}
            </p>
            {editLoad === "failed" && editRefusal ? (
              <Link
                to={
                  editRefusal.canSeeOrder
                    ? `/track/${encodeURIComponent(editCode)}`
                    : "/order"
                }
                className="ui-main-button"
              >
                {editRefusal.canSeeOrder ? "See this order" : "Start a new order"}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setLoadAttempt((attempt) => attempt + 1)}
                className="ui-main-button"
              >
                Try again
              </button>
            )}
          </div>
        ) : (
          <OrderWizard
            items={items}
            setItems={setItems}
            customer={customer}
            onCustomerChange={updateCustomer}
            paymentMethod={paymentMethod}
            setPaymentMethod={setPaymentMethod}
            pricing={pricing}
            itemAvailability={itemAvailability}
            usualItems={usualItems}
            onUsual={loadUsual}
            firstFood={firstFood}
            opensBasket={opensBasket}
            arrival={getDeliveryWindow(cutoffTime)}
            editCode={editCode}
            addsBasket={addsBasket}
            isStaff={isUserAdmin}
            isSending={loading}
            onSend={() => handleConfirmOrder()}
            message={message}
            setMessage={setMessage}
            phoneHasOrder={phoneHasOrder}
            onClosePhoneHasOrder={() => setPhoneHasOrder(false)}
          >
            {duplicateOrderHint?.trackingCode && (
              <ExistingOrderDialog
                isStaff={isUserAdmin}
                onAdd={
                  isEmployee
                    ? undefined
                    : () =>
                        openExistingOrder(
                          "/order?add=basket&edit=",
                          isUserAdmin ? { staffFood: items } : undefined,
                        )
                }
                onSecondOrder={
                  isUserAdmin
                    ? () => handleConfirmOrder({ forceCreateDuplicate: true })
                    : undefined
                }
                onView={() => openExistingOrder("/track/")}
                onClose={() => setDuplicateOrderHint(null)}
              />
            )}
            {placedOrder && (
              <OrderPlacedDialog order={placedOrder} onNext={startNextOrder} />
            )}
          </OrderWizard>
        )}
      </main>
    </div>
  );
}
