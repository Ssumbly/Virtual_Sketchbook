import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // The browser reaches the Python imaging service through the site's own address.
  rewrites: async () => [
    {
      source: "/api/imaging/:action(prepare|process)",
      destination: `${process.env.IMAGING_URL ?? "http://127.0.0.1:8000"}/:action`,
    },
  ],
  cacheComponents: true,
  partialPrefetching: true,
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
