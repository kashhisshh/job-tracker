import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Both database drivers are native/wasm packages; keep them out of the bundle.
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
};

export default nextConfig;
