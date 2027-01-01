import { useState } from "react";
import { useNavigate, Link, useLocation } from "react-router-dom";
import API from "../api";
import Navbar from "../components/Navbar";
import PasswordInput from "../components/PasswordInput";

export default function Login({ onLoginSuccess }) {
  const [formData, setFormData] = useState({ phone: "", password: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const navigate = useNavigate();
  const location = useLocation();

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    if (error) setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await API.post("/auth/login", formData);
      const { token, user } = res.data;
      const { role, name } = user;
      const roleLower = (role || "").toLowerCase();

      localStorage.setItem("token", token);
      localStorage.setItem("role", role);
      localStorage.setItem("name", name);

      if (typeof onLoginSuccess === "function") {
        onLoginSuccess(user);
      }

      if (roleLower === "admin") {
        navigate("/availability");
      } else if (
        roleLower === "employ" ||
        roleLower === "employee" ||
        roleLower === "supleyer"
      ) {
        navigate("/admin");
      } else {
        const destination = location.state?.from || "/";
        navigate(destination);
      }
    } catch (err) {
      console.error("Login error:", err);
      setError(
        err.response?.data?.message ||
          "Invalid phone number or password. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ui-page">
      <Navbar user={null} />

      <main className="flex-1 w-full max-w-md mx-auto px-4 pt-5 sm:pt-12 pb-28 sm:pb-12 space-y-4">
        <nav className="ui-tabs" aria-label="Account">
          <Link to="/login" aria-current="page">
            Sign in
          </Link>
          <Link to="/register">Create account</Link>
        </nav>

        <section className="ui-card p-5 sm:p-7">
          <h1 className="ui-title">Welcome back</h1>
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {error && (
              <p role="alert" className="ui-notice is-bad">
                {error}
              </p>
            )}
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
            <PasswordInput
              label="Password"
              name="password"
              value={formData.password}
              onChange={handleChange}
              placeholder="Enter your password"
              required
              autoComplete="current-password"
            />
            <button type="submit" disabled={loading} className="ui-main-button mt-2">
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </section>

        <Link to="/order" className="ui-text-button">
          Order without signing in
        </Link>
      </main>
    </div>
  );
}
