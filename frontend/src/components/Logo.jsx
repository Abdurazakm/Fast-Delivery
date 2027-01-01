export default function Logo({ size = 40 }) {
  return (
    <img
      src="/logo-192.webp"
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-[28%]"
    />
  );
}
