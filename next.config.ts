import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images:{
    minimumCacheTTL: 3600,
    deviceSizes: [640],
    imageSizes: [32, 48, 64, 96, 128, 256],
    remotePatterns:[
      {
        protocol:"https",
        hostname:"avatars.githubusercontent.com",
        port:'',
        pathname:"/**"
      },
      { protocol: "https", hostname: "*.googleusercontent.com", port: "", pathname: "/**" },
      ...["code", "idea", "save", "rocket"].map(name => ({
        protocol: "https" as const,
        hostname: "img.icons8.com",
        port: "",
        pathname: `/3d-fluency/100/${name}.png`,
        search: "",
      })),
    ]
  },
  async headers() {
    return [
      {
        // Apply to all routes
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
          },
          {
            key: 'Cross-Origin-Embedder-Policy',
            value: 'require-corp',
          },
        ],
      },
    ];
  },
  reactStrictMode:false
};

export default nextConfig;
