import { useState } from "react";
import { UserPlus } from "lucide-react";
import API from "../../api";

const ROLES = [
  {
    value: "employ",
    label: "Employee",
    note: "Adds manual orders and updates order status. Cannot edit or delete orders.",
  },
  {
    value: "supleyer",
    label: "Supplier",
    note: "Sees the order summary and can download the report.",
  },
];
const EMPTY_FORM = { name: "", phone: "", password: "", role: "employ" };
const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-base sm:text-sm text-slate-800 focus:ring-2 focus:ring-amber-500 outline-none";

export default function StaffAccountForm({ onCreated }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await API.post("/admin/create-staff", form);
      const { name, role } = res.data.user;
      const label = ROLES.find((r) => r.value === role)?.label || role;
      setForm(EMPTY_FORM);
      onCreated(`${label} account created for ${name}.`);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Could not create the account. Check your connection and try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5 max-w-2xl"
    >
      <div>
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-amber-600" />
          Add a Staff Account
        </h3>
        <p className="text-xs text-slate-500">
          They sign in with this phone number and password on the normal login page.
        </p>
      </div>

      <fieldset>
        <legend className="text-xs font-semibold text-slate-600 mb-1.5">Role</legend>
        <div className="grid sm:grid-cols-2 gap-3">
          {ROLES.map((role) => (
            <label
              key={role.value}
              className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                form.role === role.value
                  ? "border-amber-400 bg-amber-50/60"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <input
                type="radio"
                name="role"
                value={role.value}
                checked={form.role === role.value}
                onChange={handleChange}
                className="mt-0.5 accent-amber-600"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-800">
                  {role.label}
                </span>
                <span className="block text-xs text-slate-500">{role.note}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block">
          <span className="block text-xs font-semibold text-slate-600 mb-1">Full name</span>
          <input
            type="text"
            name="name"
            value={form.name}
            onChange={handleChange}
            required
            autoComplete="off"
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-slate-600 mb-1">Phone number</span>
          <input
            type="tel"
            name="phone"
            value={form.phone}
            onChange={handleChange}
            required
            placeholder="09... or 07..."
            autoComplete="off"
            className={INPUT_CLASS}
          />
        </label>
      </div>

      {/* Shown as plain text: the admin has to pass it on to the staff member. */}
      <label className="block">
        <span className="block text-xs font-semibold text-slate-600 mb-1">Password</span>
        <input
          type="text"
          name="password"
          value={form.password}
          onChange={handleChange}
          required
          minLength={4}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="staff-password-note"
          className={INPUT_CLASS}
        />
        <span id="staff-password-note" className="block text-xs text-slate-500 mt-1">
          At least 4 characters. Give it to them yourself; it is not shown again.
        </span>
      </label>

      {error && (
        <p
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
        >
          {error}
        </p>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold text-sm rounded-xl shadow-sm transition active:scale-95 disabled:opacity-60"
        >
          <UserPlus className="w-4 h-4" />
          {saving ? "Creating..." : "Create Account"}
        </button>
      </div>
    </form>
  );
}
