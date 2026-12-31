import axios from "axios";
import { getDeviceId } from "./utils/deviceId";

const API_KEY = import.meta.env.VITE_API_KEY || null;
export const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:4000/api";
export const BACKEND_URL = BASE_URL.replace(/\/api\/?$/, "");

const API = axios.create({
  baseURL: BASE_URL,
});

// Request interceptor to add token if it exists
API.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("token"); // get token from localStorage

    if (token) {
      config.headers["Authorization"] = `Bearer ${token}`; // attach token if available
    }
    // Attach API key from frontend .env if provided
    if (API_KEY) {
      config.headers["x-api-key"] = API_KEY;
    }
    // Only where it is needed: another header can cost a slow phone more time.
    if (config.method !== "get" || config.url.startsWith("/orders/track/")) {
      config.headers["X-Device-Id"] = getDeviceId();
    }
    // If no token, just send request without Authorization header
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

export default API;
