import type { NextConfig } from "next"

const apiUrl = process.env.API_URL ?? "http://localhost:3001"

const nextConfig: NextConfig = {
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
  // The browser only talks to the web app; /api/* is forwarded to the NestJS API
  // so login cookies stay on one site (docs/architecture.md §4.3).
  // No other site may put these pages in a frame, so nobody can trick an
  // admin into clicking Approve under a decoy (clickjacking).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ]
  },
  // The checkout was one booth's before baskets held several (05 §7.2). Links
  // from then, in emails and bookmarks, land on the market's checkout; the
  // query (the basket's items) goes along.
  async redirects() {
    return [
      {
        source: "/events/:slug/shop/:vendorSlug/checkout",
        destination: "/events/:slug/shop/checkout",
        permanent: false,
      },
    ]
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }]
  },
}

export default nextConfig
