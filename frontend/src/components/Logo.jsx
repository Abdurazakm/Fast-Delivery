export default function Logo({ size = 40 }) {
  return (
    <img
      src="/logo.png"
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-[28%]"
    />
  );
}
