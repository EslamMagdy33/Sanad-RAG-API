import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// strictPort: لو 5173 مشغول يفشل بدل ما يتحول لـ 5174، لأن الباك مسموح له 5173 بس (CORS)
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // أي طلب /api يتحوّل للباك على 5152، فالـ Frontend والـ Backend بيشتغلوا على نفس الـ Origin
    proxy: {
      "/api": { target: "http://localhost:5152", changeOrigin: true },
    },
  },
});
