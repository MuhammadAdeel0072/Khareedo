import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./src/lib/security-headers";

// Development only: `next dev` blocks its own HMR connection for any host other
// than localhost, which leaves pages un-hydrated on LAN devices: buttons do
// nothing and sign-in state never updates. Allow the configured app origin and
// this computer's own network addresses, so a phone on the same Wi-Fi works.
// `next build`/`start` ignore this option.
function allowedDevOrigins(): string[] {
  if (process.env.NODE_ENV === "production") return [];
  const hosts = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === "IPv4" && !address.internal)
    .map((address) => address.address);
  try {
    if (process.env.NEXTAUTH_URL) hosts.push(new URL(process.env.NEXTAUTH_URL).hostname);
  } catch {
    // a malformed NEXTAUTH_URL is reported by the auth layer
  }
  return hosts;
}

const nextConfig: NextConfig = {
  allowedDevOrigins: allowedDevOrigins(),
  // Security response headers + report-only CSP (src/lib/security-headers.ts).
  // Applied to every response Next.js serves (pages, API routes, static
  // assets). HSTS is included only for production builds (NODE_ENV ===
  // "production" at build time); browsers ignore it over plain HTTP.
  // No enforcing Content-Security-Policy header is ever emitted — see
  // docs/SECURITY-HEADERS.md.
  //
  // Verified live: next.config.ts headers override a route handler's own
  // header of the same name. The Safepay routes deliberately pin
  // `Referrer-Policy: no-referrer` on their own responses, so the more
  // specific rules below re-pin it — otherwise the global
  // strict-origin-when-cross-origin would silently weaken them. (Any
  // future route that returns HostedCheckoutRedirect.response() must be
  // added to this pinned list for the same reason.) Later matching rules
  // win for the same header name.
  async headers() {
    const isProduction = process.env.NODE_ENV === "production";
    const base = buildSecurityHeaders({ isProduction });
    const safepay = buildSecurityHeaders({
      isProduction,
      referrerPolicy: "no-referrer",
    });
    return [
      { source: "/:path*", headers: base },
      { source: "/api/checkout/safepay/:path*", headers: safepay },
      { source: "/api/webhooks/safepay", headers: safepay },
      // Seed product/banner images under public/images are content-stable
      // (they change only on redeploy), so repeat visits can cache them
      // immutably. Scoped to /images/* only — never pages or API routes,
      // and never user-specific data (see F-08/F-15 in the perf audit).
      {
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
  // Optional storage proxy (sandbox/CI previews only): when LOCAL_STORAGE_PROXY_URL
  // is set, storage requests are transparently proxied to a local storage service,
  // so the browser can load preview uploads same-origin. Unset in production —
  // the real Supabase Storage host is used directly.
  async rewrites() {
    const storageProxy = process.env.LOCAL_STORAGE_PROXY_URL;
    if (!storageProxy) return [];
    return [{ source: "/storage/:path*", destination: `${storageProxy}/storage/:path*` }];
  },
  images: {
    // Serve modern formats where the browser supports them (the optimiser
    // emits AVIF/WebP instead of the source PNGs for product/banner images).
    formats: ["image/avif", "image/webp"],
  remotePatterns: [
    {
      protocol: "https",
      hostname: "evsxjmtireufyymgsehx.supabase.co",
      pathname: "/storage/v1/object/public/product-images/**",
    },
    {
      protocol: "https",
      hostname: "i5.walmartimages.com",
      pathname: "/seo/**",
    },
  ],
},
  output: "standalone",
  outputFileTracingIncludes: {
    "/*": ["./generated/postgres-client/**/*"],
  },
  outputFileTracingExcludes: {
    "/*": [
      // The generated Prisma client probes process.cwd(), which makes the
      // tracer include the whole project. Keep secrets and certificates out.
      "./.env*",
      "./certs/**",
      "./backups/**",
      "./db/**",
      "./docs/**",
      "./generated/sqlite-client/**",
      "./scripts/**",
      "./tests/**",
     "./tool-results/**/*",
    ],
  },
  // Do not advertise the framework version in the X-Powered-By response
  // header (Phase 2, area D): it is fingerprinting information an attacker
  // uses to pick version-specific exploits, and nothing in the app reads it.
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    // Barrel-import optimisation for the large icon/chart/carousel libs
    // (build-time transform only; verified by a production build).
    optimizePackageImports: ["lucide-react", "recharts", "embla-carousel-react"],
  },
};

export default nextConfig;
