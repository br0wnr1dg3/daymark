import type { NextConfig } from "next";

// Only the public booking pages may be framed (that is how the embed works).
const unframeable = ["/", "/login", "/setup", "/bookings", "/events/:path*", "/availability", "/settings", "/teams/:path*", "/invite/:path*", "/booking/:path*"];

const config: NextConfig = {
  // The Docker image uses the self-contained build. `npm start` needs the regular one.
  output: process.env.STANDALONE === "true" ? "standalone" : undefined,
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      ...unframeable.map((source) => ({
        source,
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" }],
      })),
      // Booking links are secrets, so never leak them in a Referer header.
      { source: "/booking/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};
export default config;
