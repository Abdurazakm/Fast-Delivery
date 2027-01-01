import { useState } from "react";
import API from "../../api";

const ROLES = [
  {
    value: "employ",
    label: "Employee",
    note: "Adds orders and changes their status.",
  },
  {
    value: "supleyer",
    label: "Supplier",
    note: "Sees the order summary and the report.",
  },
];
const EMPTY_FORM = { name: "", phone: "", password: "", role: "employ" };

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
    <form onSubmit={handleSubmit} className="ui-card p-4 sm:p-5 space-y-4">
      <h2 className="ui-heading">Add a staff account</h2>

      <fieldset className="grid sm:grid-cols-2 gap-2">
        <legend className="sr-only">Role</legend>
        {ROLES.map((role) => (
          <label
            key={role.value}
            className="flex items-start gap-3 p-3.5 rounded-small bg-page"
          >
            <input
              type="radio"
              name="role"
              value={role.value}
              checked={form.role === role.value}
              onChange={handleChange}
              className="mt-0.5 w-5 h-5 shrink-0 accent-main"
            />
            <span className="leading-snug">
              <b className="block">{role.label}</b>
              <span className="text-muted">{role.note}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <label className="ui-field">
        Full name
        <input
          type="text"
          name="name"
          value={form.name}
          onChange={handleChange}
          required
          autoComplete="off"
          className="ui-input"
        />
      </label>
      <label className="ui-field">
        Phone number
        <input
          type="tel"
          name="phone"
          value={form.phone}
          onChange={handleChange}
          required
          placeholder="09... or 07..."
          autoComplete="off"
          className="ui-input"
        />
      </label>

      {/* Shown as plain text: the admin has to pass it on to the staff member. */}
      <label className="ui-field">
        Password
        <input
          type="text"
          name="password"
          value={form.password}
          onChange={handleChange}
          required
          minLength={4}
          placeholder="At least 4 characters"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="ui-input"
        />
      </label>
      <p className="text-muted">
        Give them the password yourself, it is not shown again.
      </p>

      {error && (
        <p role="alert" className="ui-notice is-bad">
          {error}
        </p>
      )}

      <button type="submit" disabled={saving} className="ui-main-button">
        {saving ? "Creating…" : "Create account"}
      </button>
    </form>
  );
}
