import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  webpack(config) {
    // next-auth pulls `jose` into the middleware bundle; Next flags jose's CompressionStream use as "not Edge" although the Edge
    // runtime has it (a known false positive). Only this one module's warning is silenced, so real warnings still show.
    config.ignoreWarnings = [...(config.ignoreWarnings ?? []), { module: /node_modules[\\/].*jose[\\/]dist[\\/]webapi[\\/]lib[\\/]deflate\.js/ }];
    return config;
  },
  // Content-Security-Policy additions for the embeds: video frames only from YouTube (no-cookie) and Vimeo, no plugins, no foreign framing.
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'self'; frame-ancestors 'self'" }] }];
  },
  experimental: {
    // import only the icons / chart parts / motion features that are used instead of whole packages
    optimizePackageImports: ["lucide-react", "recharts", "framer-motion", "sonner", "@zxing/browser", "clsx"],
  },
};

export default withNextIntl(nextConfig);
