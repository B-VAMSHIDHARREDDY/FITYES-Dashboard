import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// All settings come from frontend/.env (see .env.example); the fallbacks below match it.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL(".", import.meta.url)), "");
  const apiTarget = env.API_PROXY_TARGET || "http://127.0.0.1:8010";
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: {
      host: env.DEV_HOST || "localhost",
      port: Number(env.DEV_PORT) || 5173,
      strictPort: true,
      proxy: { "/api": { target: apiTarget, changeOrigin: true } },
    },
    preview: {
      proxy: { "/api": { target: apiTarget, changeOrigin: true } },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: { react: ["react", "react-dom", "react-router-dom"], charts: ["recharts"], motion: ["framer-motion"] },
        },
      },
    },
  };
});
