const path = require('path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Assets sempre a partir da origem do CRM: permite servir a página pública
  // do Plano 90 em duacriativa.com/plano-90-dias (proxy do site oficial)
  // sem quebrar chunks, CSS e imagens.
  assetPrefix:
    process.env.NODE_ENV === 'production'
      ? 'https://crm.duacriativa.com.br'
      : undefined,
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': path.join(__dirname, 'src'),
    };
    return config;
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: 'ui-avatars.com' },
    ],
  },
};

module.exports = nextConfig;
