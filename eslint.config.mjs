import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTypescript,
  { ignores: ['**/.next/**', '**/.open-next/**', '**/node_modules/**', '**/.wrangler/**', '**/.recon/**', '**/backups/**'] },
  { rules: { '@next/next/no-html-link-for-pages': 'off' } },
];

export default config;
