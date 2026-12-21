import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev server forwards API, redirect and probe paths to FastAPI on :8000.
const api = "http://localhost:8000";
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": api,
      "^/s/.*": api, // only short links like /s/abc123 (not /src)
      "/health": api,
      "/ready": api,
    },
  },
});