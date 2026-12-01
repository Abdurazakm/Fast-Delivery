import { Plus, X } from "lucide-react";

export default function AddItemPicker({
  showAddMenu, handleDoneCustomizing, setShowAddMenu,
  getSelectableFoodTypes, getBasePriceForFoodType, items,
  activeItemIndex, addItem, FOOD_TYPE_LABELS,
}) {
  const add = (foodType, customize = false) => {
    if (activeItemIndex != null) handleDoneCustomizing();
    addItem(foodType, { customize });
  };
  if (!showAddMenu) {
    return (
      <button type="button" data-order-guide="add" onClick={() => { handleDoneCustomizing(); setShowAddMenu(true); }}
        className="w-full min-h-12 p-3 border border-gray-300 hover:bg-gray-50 rounded-2xl font-bold flex items-center justify-center gap-2">
        <Plus className="w-4 h-4" /> Add another item
      </button>
    );
  }
  return (
    <section aria-label="Add food" className="bg-white rounded-3xl p-4 border border-gray-200 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 data-order-guide="add" className="font-bold text-gray-950">Add food</h3>
          <p className="text-sm text-gray-600">Add standard options or customize your own.</p>
        </div>
        <button type="button" onClick={() => setShowAddMenu(false)} aria-label="Close food picker" className="min-w-11 rounded-full hover:bg-gray-100 flex items-center justify-center">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {getSelectableFoodTypes().map((foodType) => {
          const price = getBasePriceForFoodType(foodType);
          const quantity = items.filter((item) => item.foodType === foodType)
            .reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
          const customizable = ["ertib", "wrap", "fetira", "donut"].includes(foodType);
          const label = FOOD_TYPE_LABELS[foodType];
          return (
            <div key={foodType} className="rounded-2xl border border-gray-200 p-3 space-y-3">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <p className="font-bold text-gray-900">{label}</p>
                  <p className="text-sm text-gray-600">{price != null ? `${price} Birr` : "Price on menu"}</p>
                </div>
                {quantity > 0 && <span className="text-xs text-gray-600">{quantity} in cart</span>}
              </div>
              <div className="flex gap-2">
                <button type="button" aria-label={`Add ${label}`} onClick={() => add(foodType)} className="flex-1 rounded-xl bg-amber-800 text-white font-bold px-3 flex items-center justify-center gap-1 hover:bg-amber-900">
                  <Plus className="w-4 h-4" /> Add
                </button>
                {customizable && (
                  <button type="button" aria-label={`Customize new ${label}`} onClick={() => add(foodType, true)} className="flex-1 rounded-xl border border-gray-300 font-semibold text-gray-800 px-3 hover:bg-gray-50">
                    Customize
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
