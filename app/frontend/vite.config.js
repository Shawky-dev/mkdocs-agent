import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const proxy = { "/chat": process.env.BACKEND_URL || "http://localhost:8000" };

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy, host: true, port: 3000 },
});
