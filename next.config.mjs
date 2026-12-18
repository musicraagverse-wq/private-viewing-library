/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" },
    ],
    formats: ["image/avif", "image/webp"],
    // Posters are effectively immutable per URL — cache optimized variants
    // for a day instead of re-optimizing every minute.
    minimumCacheTTL: 86400,
    deviceSizes: [360, 480, 640, 828, 1080, 1280, 1600, 1920],
    imageSizes: [64, 96, 128, 176, 256, 384],
  },
  async redirects() {
    return [
      { source: "/artists", destination: "/actors", permanent: true },
      { source: "/artists/:path*", destination: "/actors/:path*", permanent: true },
      { source: "/artist/:path*", destination: "/actor/:path*", permanent: true },
    ];
  },
};

export default nextConfig;
