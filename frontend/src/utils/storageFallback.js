// Some phones block site storage (private mode, "block cookies", some in-app
// browsers). There, even reading window.localStorage throws and takes the whole
// app down. Fall back to memory: the app works, but forgets on close.
function createMemoryStorage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(String(key)) ?? null,
    setItem: (key, value) => void values.set(String(key), String(value)),
    removeItem: (key) => void values.delete(String(key)),
    clear: () => values.clear(),
  };
}

for (const name of ["localStorage", "sessionStorage"]) {
  let usable = false;
  try {
    window[name].getItem("storage-check");
    usable = true;
  } catch {
    // Blocked, or null in some in-app browsers.
  }
  if (!usable) {
    try {
      Object.defineProperty(window, name, {
        value: createMemoryStorage(),
        configurable: true,
      });
    } catch (err) {
      console.warn(`Could not replace blocked ${name}:`, err);
    }
  }
}
