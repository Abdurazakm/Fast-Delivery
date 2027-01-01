import { useState, useEffect, useRef } from "react";
import { Bell, Trash2, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";

dayjs.extend(relativeTime);

import {
  NOTIFICATIONS_UPDATED_EVENT,
  getStoredNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  clearAllNotifications,
} from "../notificationStore";

export default function NotificationBell() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState(() => getStoredNotifications());
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef(null);

  // Sync notifications with central store across all pages, tabs, and timer ticks
  useEffect(() => {
    const sync = () => {
      setNotifications(getStoredNotifications());
    };
    sync();

    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, sync);
    window.addEventListener("storage", sync);

    // Periodic check every 60s to automatically prune notifications passing the 24-hour mark
    const timer = setInterval(() => {
      sync();
    }, 60000);

    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, sync);
      window.removeEventListener("storage", sync);
      clearInterval(timer);
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [open]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleMarkAllRead = () => {
    const updated = markAllNotificationsAsRead();
    setNotifications(updated);
  };

  const handleClearAll = () => {
    const updated = clearAllNotifications();
    setNotifications(updated);
  };

  const handleMarkAsRead = (id) => {
    const updated = markNotificationAsRead(id);
    setNotifications(updated);
  };

  const handleItemClick = (item) => {
    handleMarkAsRead(item.id);
    if (item.url) {
      setOpen(false);
      if (item.url.startsWith("/")) {
        navigate(item.url);
        if (item.url.includes("#")) {
          const hash = item.url.slice(item.url.indexOf("#"));
          setTimeout(() => {
            const el = document.querySelector(hash);
            if (el) {
              el.scrollIntoView({ behavior: "smooth", block: "start" });
              el.classList.add(
                "ring-4",
                "ring-main",
                "ring-offset-4",
              );
              setTimeout(() => {
                el.classList.remove(
                  "ring-4",
                  "ring-main",
                  "ring-offset-4",
                );
              }, 3000);
            }
          }, 150);
        }
      } else {
        window.location.href = item.url;
      }
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="ui-icon-button relative"
        aria-label="Open notifications"
      >
        <Bell aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 grid place-items-center min-w-5 h-5 px-1 rounded-full bg-main text-white text-xs font-extrabold">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="ui-card fixed left-3 right-3 top-17 z-50 overflow-hidden sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
          <div className="flex items-center pl-4 pr-2 py-2 border-b border-line">
            <h2 className="ui-heading flex-1">Notifications</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="min-h-11 px-2 text-sm font-bold underline underline-offset-4"
              >
                Read all
              </button>
            )}
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="grid place-items-center w-11 h-11 rounded-full text-bad"
                aria-label="Clear all"
              >
                <Trash2 className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="grid place-items-center w-11 h-11 rounded-full"
              aria-label="Close"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-line">
            {notifications.length === 0 && (
              <p className="p-6 text-center text-muted">No notifications yet</p>
            )}
            {notifications.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemClick(item)}
                className={`block w-full p-4 text-left ${
                  item.read ? "" : "bg-soft"
                }`}
              >
                <span className="flex items-center gap-2 font-bold">
                  {!item.read && (
                    <i className="w-2 h-2 rounded-full bg-main shrink-0" />
                  )}
                  <span className="flex-1">{item.title}</span>
                  <small className="text-xs font-medium text-muted shrink-0">
                    {dayjs(item.timestamp).fromNow()}
                  </small>
                </span>
                <span className="block mt-1 text-sm text-muted break-words">
                  {item.message}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
