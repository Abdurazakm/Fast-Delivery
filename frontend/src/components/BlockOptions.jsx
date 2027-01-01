/** The blocks a phone offers while someone types theirs. */
export default function BlockOptions({ id }) {
  return (
    <datalist id={id}>
      {Array.from({ length: 28 }, (_, index) => (
        <option key={index} value={`Block ${index + 1}`} />
      ))}
    </datalist>
  );
}
