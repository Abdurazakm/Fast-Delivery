import { useLocation, Link } from "react-router-dom";
import { Home, ShoppingBag, Bike, User, LogIn } from "lucide-react";

export default function MobileBottomNav({ user }) {
  const location = useLocation();
  const pathname = location.pathname;

  const isTrackPage = pathname.startsWith("/track");
  const isAuthenticated = Boolean(user) || Boolean(localStorage.getItem("token"));

  const navItems = [
    {
      id: "home",
      label: "Home",
      icon: Home,
      path: "/",
      isActive: pathname === "/" || pathname === "/menu",
    },
    {
      id: "order",
      label: "Order",
      icon: ShoppingBag,
      path: "/order",
      isActive: pathname.startsWith("/order"),
      highlight: !pathname.startsWith("/order"),
    },
    {
      id: "track",
      label: "Track",
      icon: Bike,
      path: "/track",
      isActive: isTrackPage,
    },
    isAuthenticated
      ? {
          id: "profile",
          label: "Profile",
          icon: User,
          path: "/profile",
          isActive: pathname === "/profile",
        }
      : {
          id: "login",
          label: "Sign in",
          icon: LogIn,
          path: "/login",
          isActive: pathname === "/login" || pathname === "/register",
        },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="fixed bottom-0 inset-x-0 z-40 sm:hidden border-t border-line bg-white px-2 py-1.5"
      style={{
        height: "calc(3.625rem + env(safe-area-inset-bottom, 0px))",
        paddingBottom: "max(0.375rem, env(safe-area-inset-bottom))",
      }}
    >
      <div className="flex items-center justify-around max-w-md mx-auto">
        {navItems.map(({ id, label, icon, path, isActive, highlight }) => {
          const Icon = icon;
          return (
            <Link
              key={id}
              to={path}
              aria-current={isActive ? "page" : undefined}
              className={`flex flex-col items-center gap-1 min-w-13 text-xs leading-none font-bold ${
                highlight ? "-mt-5" : "py-1"
              } ${isActive ? "text-main" : highlight ? "text-ink" : "text-muted"}`}
            >
              {highlight ? (
                <span className="grid place-items-center w-12 h-12 rounded-small bg-main text-white shadow-card">
                  <Icon className="w-6 h-6" aria-hidden="true" />
                </span>
              ) : (
                <Icon className="w-5 h-5" aria-hidden="true" />
              )}
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
