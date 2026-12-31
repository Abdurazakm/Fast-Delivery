import { getOptionTags } from "./choices";

/** What is in an item, each topping in its own colour, and `children` after. */
export default function OptionTags({ item, children }) {
  return (
    <span className="ow-tags">
      {getOptionTags(item).map(({ key, label }) => (
        <span key={label} className={`ow-tag ${key}`}>
          {label}
        </span>
      ))}
      {children}
    </span>
  );
}
