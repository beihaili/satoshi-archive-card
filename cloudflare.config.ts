export default {
  worker: {
    name: "satoshi-archive-card",
    compatibilityDate: "2026-12-06",
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "single-page-application",
    },
    domains: ["satoshi.bhbtc.xyz"],
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
  },
};
