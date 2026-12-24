import { webcrypto } from "node:crypto";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// Node 18 n'expose pas `crypto` en global (requis par serialize-javascript/terser
// lors de la génération du service worker). Polyfill Web Crypto.
if (!globalThis.crypto) {
  (globalThis as { crypto: Crypto }).crypto = webcrypto as unknown as Crypto;
}

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/favicon.svg"],
      manifest: {
        name: "BPM Log",
        short_name: "BPM Log",
        description: "Gestion du parc matériel BPM",
        theme_color: "#0b0f14",
        background_color: "#0b0f14",
        display: "standalone",
        orientation: "portrait",
        start_url: "/",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        // La 3D du plan ne sert qu'en ligne, sur ordinateur : un téléphone ne la télécharge
        // jamais.
        globIgnores: ["**/moteur3d-*.js"],
        importScripts: ["push-sw.js"],
        // Le fallback SPA (index.html) ne doit pas capter les navigations vers l'API :
        // ouvrir /api/photos/... dans un onglet afficherait la 404 du routeur React.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Sauf la structure 3D d'un plan : lourde, et inutile hors ligne.
            urlPattern: ({ url }) =>
              url.pathname.startsWith("/api/") && !url.pathname.endsWith("/plan/scene"),
            handler: "NetworkFirst",
            options: {
              cacheName: "api-cache",
              networkTimeoutSeconds: 5,
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      // Surchargé par scripts/worktree-stack.sh (port API dynamique par worktree).
      "/api": process.env.API_PROXY_TARGET || "http://localhost:8000",
    },
  },
});
