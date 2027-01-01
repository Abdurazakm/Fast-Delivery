import { Link, useLocation } from "react-router-dom";
import {
  Home,
  Utensils,
  ShoppingBag,
  Bike,
  ClipboardList,
  User,
} from "lucide-react";
import NotificationBell from "./NotificationBell";
import Logo from "./Logo";

const LINKS = [
  { name: "Home", path: "/", icon: Home },
  { name: "Menu", path: "/menu", icon: Utensils },
  { name: "Order", path: "/order", icon: ShoppingBag },
  { name: "Track", path: "/track", icon: Bike },
];
const STAFF_ROLES = ["admin", "employ", "employee", "supleyer"];

export default function Navbar({ user }) {
  const { pathname } = useLocation();
  const isStaff = STAFF_ROLES.includes((user?.role || "").toLowerCase());
  const isSignedIn = Boolean(user) || Boolean(localStorage.getItem("token"));
  const isCurrent = (path) =>
    path === "/" ? pathname === "/" : pathname.startsWith(path);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2.5 shrink-0">
          <Logo />
          <span className="leading-tight">
            <span className="block text-base sm:text-lg font-extrabold tracking-tight">
              Fetan <span className="text-main">Delivery</span>
            </span>
            <span className="block text-xs font-semibold text-muted">
              AASTU Campus
            </span>
          </span>
        </Link>

        <nav
          aria-label="Desktop Navigation"
          className="ui-tabs hidden md:flex bg-page shadow-none"
        >
          {LINKS.map(({ name, path, icon }) => {
            const Icon = icon;
            return (
              <Link
                key={name}
                to={path}
                aria-current={isCurrent(path) ? "page" : undefined}
                className="px-3.5"
              >
                <Icon aria-hidden="true" />
                {name}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          {isStaff && (
            <Link to="/admin" className="ui-button is-soft px-3" aria-label="Dashboard">
              <ClipboardList aria-hidden="true" />
              <span className="hidden min-[400px]:inline">Dashboard</span>
            </Link>
          )}
          {isSignedIn ? (
            <Link to="/profile" className="ui-button is-soft hidden sm:inline-flex">
              <User aria-hidden="true" />
              <span className="max-w-28 truncate">{user?.name || "Profile"}</span>
            </Link>
          ) : (
            <>
              <Link to="/login" className="ui-button is-soft hidden sm:inline-flex">
                Sign in
              </Link>
              <Link to="/register" className="ui-button hidden lg:inline-flex">
                Create account
              </Link>
            </>
          )}
          <NotificationBell />
        </div>
      </div>
    </header>
  );
}
