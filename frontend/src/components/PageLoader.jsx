import Logo from "./Logo";

/** The same as the first loading screen in index.html. */
export default function PageLoader({ message }) {
  return (
    <div
      role="status"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-page p-6 text-center"
    >
      <Logo size={80} />
      <p className="mt-5 text-xl font-extrabold tracking-tight">
        Fetan <span className="text-main">Delivery</span>
      </p>
      <p className="mt-1 font-semibold text-muted">{message}</p>
      <div className="ui-loader-bar mt-5" />
    </div>
  );
}
