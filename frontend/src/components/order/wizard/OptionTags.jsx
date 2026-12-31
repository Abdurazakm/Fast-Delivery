import { getOptionTags } from "./choices";

/** What is in an item, as tags, and `children` after. */
export default function OptionTags({ item, children }) {
  return (
    <span className="ow-tags">
      {getOptionTags(item).map((label) => (
        <span key={label} className="ow-tag">
          {label}
        </span>
      ))}
      {children}
    </span>
  );
}
