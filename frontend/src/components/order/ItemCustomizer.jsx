export default function ItemCustomizer({
  item,
  index,
  handleItemChange,
  setItems,
  toggleItemField,
  pricing,
  DONUT_PACKAGE_OPTIONS,
  describeItem,
}) {
  const pricePrefix = item.foodType === "wrap" ? "wrap" : "ertib";
  return (
    <>
      {/* SHARED ERTIB AND WRAP CUSTOMIZATION */}
      {(item.foodType === "ertib" || item.foodType === "wrap") && (
        <div className="space-y-3 pt-1">
          {/* Normal vs Special Pills */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
              {item.foodType === "wrap" ? "Wrap Type (ቂጣ)" : "Ertib Type"}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  handleItemChange(index, {
                    target: { name: "ertibType", value: "normal" },
                  })
                }
                aria-pressed={item.ertibType === "normal"}
                className={`py-2.5 sm:py-3 px-3 min-h-[46px] rounded-xl text-xs sm:text-sm font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                  item.ertibType === "normal"
                    ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                    : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                }`}
              >
                Normal ({pricing?.[`${pricePrefix}NormalPrice`]} Birr)
              </button>
              <button
                type="button"
                onClick={() =>
                  handleItemChange(index, {
                    target: { name: "ertibType", value: "special" },
                  })
                }
                aria-pressed={item.ertibType === "special"}
                className={`py-2.5 sm:py-3 px-3 min-h-[46px] rounded-xl text-xs sm:text-sm font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                  item.ertibType === "special"
                    ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                    : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                }`}
              >
                Special ({pricing?.[`${pricePrefix}SpecialPrice`]} Birr)
              </button>
            </div>
          </div>

          {/* Quick Condiment Presets (1-Tap Selection) */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">
                Quick Topping Presets
              </label>
              <span className="text-[10px] text-gray-500 font-semibold">
                1-Tap Choice
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  setItems((prev) =>
                    prev.map((it, i) =>
                      i === index
                        ? {
                            ...it,
                            Felafil: true,
                            ketchup: true,
                            spices: true,
                            extraKetchup: false,
                            doubleFelafil: false,
                          }
                        : it,
                    ),
                  );
                }}
                className={`py-2 px-1.5 sm:px-2 rounded-xl text-xs font-bold border transition active:scale-95 cursor-pointer text-center ${
                  item.Felafil &&
                  item.ketchup &&
                  item.spices &&
                  !item.extraKetchup &&
                  !item.doubleFelafil
                    ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                    : "bg-white text-gray-700 border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                }`}
              >
                <span className="block text-xs">Standard</span>
                <span className="text-[10px] font-normal opacity-75 block">
                  All Toppings
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setItems((prev) =>
                    prev.map((it, i) =>
                      i === index
                        ? {
                            ...it,
                            Felafil: true,
                            ketchup: true,
                            spices: false,
                            extraKetchup: false,
                            doubleFelafil: false,
                          }
                        : it,
                    ),
                  );
                }}
                className={`py-2 px-1.5 sm:px-2 rounded-xl text-xs font-bold border transition active:scale-95 cursor-pointer text-center ${
                  item.Felafil &&
                  item.ketchup &&
                  !item.spices &&
                  !item.extraKetchup &&
                  !item.doubleFelafil
                    ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                    : "bg-white text-gray-700 border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                }`}
              >
                <span className="block text-xs">No Spice</span>
                <span className="text-[10px] font-normal opacity-75 block">
                  Mild
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setItems((prev) =>
                    prev.map((it, i) =>
                      i === index
                        ? {
                            ...it,
                            Felafil: true,
                            ketchup: true,
                            spices: true,
                            extraKetchup: true,
                            doubleFelafil: true,
                          }
                        : it,
                    ),
                  );
                }}
                className={`py-2 px-1.5 sm:px-2 rounded-xl text-xs font-bold border transition active:scale-95 cursor-pointer text-center ${
                  item.extraKetchup && item.doubleFelafil
                    ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                    : "bg-white text-gray-700 border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                }`}
              >
                <span className="block text-xs">Loaded</span>
                <span className="text-[10px] font-normal opacity-75 block">
                  Double Extras
                </span>
              </button>
            </div>
          </div>

          {/* Seasoning & Extras Pill Toggles */}
          <details className="order-disclosure">
            <summary>Customize toppings and extras</summary>
            <div className="pt-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                Custom Extras & Toggles
              </label>
              <div className="flex flex-wrap gap-2 text-xs sm:text-sm">
                <button
                  type="button"
                  onClick={() => toggleItemField(index, "Felafil")}
                  aria-pressed={Boolean(item.Felafil)}
                  className={`py-2.5 px-3 min-h-[42px] rounded-xl font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                    item.Felafil
                      ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                      : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                  }`}
                >
                  {item.Felafil ? "Felafil" : "No Felafil"}
                </button>

                <button
                  type="button"
                  onClick={() => toggleItemField(index, "spices")}
                  aria-pressed={Boolean(item.spices)}
                  className={`py-2.5 px-3 min-h-[42px] rounded-xl font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                    item.spices
                      ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                      : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                  }`}
                >
                  {item.spices ? "Spices" : "No Spices"}
                </button>

                <button
                  type="button"
                  onClick={() => toggleItemField(index, "ketchup")}
                  aria-pressed={Boolean(item.ketchup)}
                  className={`py-2.5 px-3 min-h-[42px] rounded-xl font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                    item.ketchup
                      ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                      : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                  }`}
                >
                  {item.ketchup ? "Ketchup" : "No Ketchup"}
                </button>

                <button
                  type="button"
                  onClick={() => toggleItemField(index, "extraKetchup")}
                  aria-pressed={Boolean(item.extraKetchup)}
                  className={`py-2.5 px-3 min-h-[42px] rounded-xl font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                    item.extraKetchup
                      ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                      : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                  }`}
                >
                  + Extra Ketchup (+{pricing?.extraKetchupPrice} Birr)
                </button>

                <button
                  type="button"
                  onClick={() => toggleItemField(index, "doubleFelafil")}
                  aria-pressed={Boolean(item.doubleFelafil)}
                  className={`py-2.5 px-3 min-h-[42px] rounded-xl font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                    item.doubleFelafil
                      ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                      : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                  }`}
                >
                  + Double Felafil (+{pricing?.doubleFelafilPrice} Birr)
                </button>
              </div>
            </div>
          </details>
          <p className="text-sm text-gray-700">{describeItem(item)}</p>
          <p className="text-sm text-gray-500">
            Choosing a preset replaces your topping and extra selections.
          </p>
        </div>
      )}

      {/* FETIRA CUSTOMIZATION */}
      {item.foodType === "fetira" && (
        <div className="space-y-2 pt-1">
          <p className="text-sm text-gray-600">Includes 3 eggs per Fetira.</p>
          <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">
            Extra Eggs (+{pricing?.fetiraExtraEggPrice} Birr / egg)
          </label>
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() =>
                  handleItemChange(index, {
                    target: { name: "extraEggs", value: num },
                  })
                }
                aria-pressed={(Number(item.extraEggs) || 0) === num}
                className={`flex-1 py-2.5 px-2 min-h-[44px] rounded-xl text-xs sm:text-sm font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                  (Number(item.extraEggs) || 0) === num
                    ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                    : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                }`}
              >
                {num === 0 ? "Standard" : `+${num} Egg${num > 1 ? "s" : ""}`}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* DONUT CUSTOMIZATION */}
      {item.foodType === "donut" && (
        <div className="space-y-2 pt-1">
          <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">
            Package Size
          </label>
          <div className="grid grid-cols-2 gap-2">
            {DONUT_PACKAGE_OPTIONS.map((pairs) => (
              <button
                key={pairs}
                type="button"
                onClick={() =>
                  handleItemChange(index, {
                    target: { name: "donutPairsPerPackage", value: pairs },
                  })
                }
                aria-pressed={
                  (Number(item.donutPairsPerPackage) || 1) === pairs
                }
                className={`py-2.5 sm:py-3 px-3 min-h-[46px] rounded-xl text-xs sm:text-sm font-extrabold border-2 transition cursor-pointer active:scale-98 ${
                  (Number(item.donutPairsPerPackage) || 1) === pairs
                    ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                    : "bg-white text-gray-800 border-gray-200 hover:border-amber-300"
                }`}
              >
                {pairs} Pair{pairs > 1 ? "s" : ""} ({pairs * 2} donuts per
                package)
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
