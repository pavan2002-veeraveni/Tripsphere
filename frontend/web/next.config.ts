import type { NextConfig } from 'next';
import fs from 'fs';
import path from 'path';

const isMonorepoRootPresent = fs.existsSync(path.join(__dirname, '../../backend'));

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: isMonorepoRootPresent ? path.join(__dirname, '../..') : __dirname,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
};

export default nextConfig;
