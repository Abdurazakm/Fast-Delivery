import { getOptionTags } from "./choices";

/** What is in an item, as tags. */
export default function OptionTags({ item }) {
  return (
    <span className="ow-tags">
      {getOptionTags(item).map((label) => (
        <span key={label} className="ow-tag">
          {label}
        </span>
      ))}
    </span>
  );
}
