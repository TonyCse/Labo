import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Badge de développement à droite : le sélecteur des variantes du contact occupe le coin gauche
  devIndicators: { position: "bottom-right" },
  partialPrefetching: true,
  // Deux layouts racines (Labo sur /, Bizarre sur /bizarre) : la 404 a son propre document
  experimental: { globalNotFound: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
