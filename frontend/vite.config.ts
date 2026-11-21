import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Engram",
        short_name: "Engram",
        description: "Seu app de estudo: Fontes, resumos e flashcards com revisão espaçada.",
        lang: "pt-BR",
        start_url: "/",
        display: "standalone",
        background_color: "#0B0B10",
        theme_color: "#0B0B10",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: { navigateFallbackDenylist: [/^\/api/, /^\/__arquivo/], importScripts: ["sw-arquivos.js"] },
    }),
  ],
  server: { port: 5173, proxy: { "/api": "http://localhost:8000" } },
});
