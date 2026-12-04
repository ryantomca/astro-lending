/** The public site is one page (public/site.html); "/" serves it. /login and /portal are the client and agent portal. */
const portalHeaders = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

export default {
  // Purchase agreement PDFs are uploaded through a form (Vercel allows up to 4.5 MB per request).
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  async rewrites() {
    return { beforeFiles: [{ source: "/", destination: "/site.html" }] };
  },
  async headers() {
    return [
      { source: "/login", headers: portalHeaders },
      { source: "/portal", headers: portalHeaders },
      { source: "/portal/:path*", headers: portalHeaders },
      // View-only share links carry a secret in the URL: never send it on to other sites.
      { source: "/share/:path*", headers: [...portalHeaders.filter((h) => h.key !== "Referrer-Policy"), { key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};
