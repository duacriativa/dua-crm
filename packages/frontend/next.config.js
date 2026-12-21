const path = require('path');

// Assets a partir da origem do CRM em produção: permite servir a página
// pública do Plano 90 em duacriativa.com/plano-90-dias (proxy do site
// oficial) sem quebrar chunks, CSS e imagens.
//
// NÃO pode valer em ambiente de prévia (PR environment do Railway): lá o
// HTML apontava CSS/JS para crm.duacriativa.com.br, que serve outra build,
// e a prévia abria branca/sem estilo. Por isso o prefixo só entra quando o
// ambiente Railway é o de produção (ou quando não há Railway, ex. build
// local de produção). NEXT_PUBLIC_ASSET_PREFIX força um valor; vazio desliga.
const railwayEnv = process.env.RAILWAY_ENVIRONMENT_NAME;
const isRailwayProduction = !railwayEnv || railwayEnv === 'production';
const assetPrefix =
  process.env.NEXT_PUBLIC_ASSET_PREFIX !== undefined
    ? process.env.NEXT_PUBLIC_ASSET_PREFIX || undefined
    : process.env.NODE_ENV === 'production' && isRailwayProduction
      ? 'https://crm.duacriativa.com.br'
      : undefined;

/** @type {import('next').NextConfig} */
const nextConfig = {
  assetPrefix,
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
