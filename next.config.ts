import type { NextConfig } from "next";
import withPWA from "@ducanh2912/next-pwa";

/**
 * Misho, 21 Dec: the site was cut down to the designer's home page, sign-in,
 * payment and the legal pages. Every address the old app gave out (links in
 * WhatsApp messages, bookmarks, Stripe's return to /chat?checkout=…) lands on
 * the home page instead of a 404; the query is kept, so a payment return is
 * still announced there.
 */
const GONE = [
  "/chat/:path*",
  "/profile/:path*",
  "/updates/:path*",
  "/paths/:path*",
  "/members/:path*",
  "/onboarding/:path*",
  "/evening-card",
  "/setup",
];

const nextConfig: NextConfig = {
  async redirects() {
    return [
      ...GONE.map((source) => ({ source, destination: "/", permanent: false })),
      { source: "/pricing", destination: "/#pricing", permanent: false },
      { source: "/join", destination: "/login", permanent: false },
    ];
  },
};

export default withPWA({
  dest: "public",
  customWorkerSrc: "worker",
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  reloadOnOnline: true,
  disable: process.env.NODE_ENV === "development",
  workboxOptions: {
    disableDevLogs: true,
    navigateFallbackDenylist: [/\/threads\/stream/],
    runtimeCaching: [
      {
        // SSE stream — never intercept
        urlPattern: /^https:\/\/api\.netai\.guru\/threads\/stream/,
        handler: "NetworkOnly",
      },
      {
        // All backend API calls — NetworkOnly. Authenticated responses must
        // NEVER be cached: the SW cache is not keyed by the Authorization
        // header, so a cached response can leak one user's content to the
        // next account on the same device.
        urlPattern: /^https:\/\/api\.netai\.guru\/.*/,
        handler: "NetworkOnly",
      },
      {
        // Legacy backend domain — same rules, kept until fully retired.
        urlPattern: /^https:\/\/ally-backend-production\.up\.railway\.app\/.*/,
        handler: "NetworkOnly",
      },
    ],
  },
})(nextConfig);
