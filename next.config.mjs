/** The whole site is one page (public/site.html); "/" serves it. */
export default {
  async rewrites() {
    return { beforeFiles: [{ source: "/", destination: "/site.html" }] };
  },
};
