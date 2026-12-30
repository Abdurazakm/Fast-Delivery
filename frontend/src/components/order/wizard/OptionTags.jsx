import { getOptionTags } from "./choices";

/** What is in an item, each topping in its own colour. */
export default function OptionTags({ item }) {
  return (
    <span className="ow-tags">
      {getOptionTags(item).map(({ key, label }) => (
        <span key={label} className={`ow-tag ${key}`}>
          {label}
        </span>
      ))}
    </span>
  );
}
