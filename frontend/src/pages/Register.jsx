import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import API from "../api";
import Navbar from "../components/Navbar";
import BlockOptions from "../components/BlockOptions";
import PasswordInput from "../components/PasswordInput";
import Toast from "./Toast";

export default function Register({ onLoginSuccess }) {
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    block: "",
    password: "",
    confirmPassword: "",
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);

  const navigate = useNavigate();

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    if (error) setError("");
  };

  const passwordsMatch =
    Boolean(formData.password) &&
    Boolean(formData.confirmPassword) &&
    formData.password === formData.confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (formData.password !== formData.confirmPassword) {
      setError("The two passwords are not the same.");
      return;
    }

    if (formData.password.length < 4) {
      setError("Password must be at least 4 characters long.");
      return;
    }

    setLoading(true);

    try {
      // 1. Register with backend
      const regPayload = {
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        block: formData.block.trim(),
        password: formData.password,
      };

      const res = await API.post("/auth/register", regPayload);

      // 2. Seamless auto-login right after registration
      try {
        const loginRes = await API.post("/auth/login", {
          phone: formData.phone.trim(),
          password: formData.password,
        });

        const { token, user } = loginRes.data;
        localStorage.setItem("token", token);
        localStorage.setItem("role", user.role);
        localStorage.setItem("name", user.name);

        if (typeof onLoginSuccess === "function") {
          onLoginSuccess(user);
        }

        setToast({
          message: "Account created successfully! Welcome to Fetan Delivery.",
          type: "success",
        });

        setTimeout(() => {
          navigate("/profile");
        }, 800);
        return;
      } catch {
        // Fallback if auto-login endpoint fails: redirect to login
        setToast({
          message: "Account created. Please sign in.",
          type: "success",
        });
        setTimeout(() => {
          navigate("/login");
        }, 1200);
      }
    } catch (err) {
      console.error("Registration error:", err);
      const errorMessage =
        err.response?.data?.message ||
        "Could not create account. Please check your information and try again.";
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ui-page">
      <Navbar user={null} />

      <main className="flex-1 w-full max-w-md mx-auto px-4 pt-5 sm:pt-12 pb-28 sm:pb-12 space-y-4">
        <nav className="ui-tabs" aria-label="Account">
          <Link to="/login">Sign in</Link>
          <Link to="/register" aria-current="page">
            Create account
          </Link>
        </nav>

        <section className="ui-card p-5 sm:p-7">
          <h1 className="ui-title">Create account</h1>
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {error && (
              <p role="alert" className="ui-notice is-bad">
                {error}
              </p>
            )}
            <label className="ui-field">
              Full name
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                placeholder="e.g. Abebe Kebede"
                required
                autoComplete="name"
                className="ui-input"
              />
            </label>
            <label className="ui-field">
              Phone number
              <input
                type="tel"
                name="phone"
                value={formData.phone}
                onChange={handleChange}
                placeholder="09... or 07..."
                required
                autoComplete="tel"
                inputMode="tel"
                className="ui-input"
              />
            </label>
            <label className="ui-field">
              Your block
              <input
                list="registerBlockOptions"
                type="text"
                name="block"
                value={formData.block}
                onChange={handleChange}
                placeholder="Optional, e.g. Block 14"
                className="ui-input"
              />
              <BlockOptions id="registerBlockOptions" />
            </label>
            <PasswordInput
              label="Password"
              name="password"
              value={formData.password}
              onChange={handleChange}
              placeholder="At least 4 characters"
              required
              minLength={4}
              autoComplete="new-password"
            />
            <PasswordInput
              label="Password again"
              name="confirmPassword"
              value={formData.confirmPassword}
              onChange={handleChange}
              placeholder="The same password"
              required
              minLength={4}
              autoComplete="new-password"
              aria-invalid={Boolean(formData.confirmPassword) && !passwordsMatch}
            />
            <button type="submit" disabled={loading} className="ui-main-button mt-2">
              {loading ? "Creating account…" : "Create account"}
            </button>
          </form>
        </section>

        <Link to="/order" className="ui-text-button">
          Order without signing in
        </Link>
      </main>

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
