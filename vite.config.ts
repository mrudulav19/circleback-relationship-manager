/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { readFileSync } from 'node:fs';

/**
 * Security headers come from vercel.json, so `npm run preview` serves the production build with
 * exactly the headers Vercel adds (CSP included) and a CSP violation shows up before deploying.
 * In preview, the local Supabase stack (http://127.0.0.1:54321) is allowed as well.
 */
function productionHeaders(): Record<string, string> {
  const vercel = JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'vercel.json'), 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const all = vercel.headers.find((h) => h.source === '/(.*)')?.headers ?? [];
  const out = Object.fromEntries(all.map((h) => [h.key, h.value]));
  delete out['Strict-Transport-Security']; // preview is plain http
  out['Content-Security-Policy'] = out['Content-Security-Policy']
    .replace('; upgrade-insecure-requests', '')
    .replace('connect-src', 'connect-src http://127.0.0.1:54321 ws://127.0.0.1:54321 http://localhost:54321 ws://localhost:54321');
  return out;
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  preview: { headers: productionHeaders() },
  build: {
    rolldownOptions: {
      output: {
        // Keep app code, React and the Supabase SDK in separate cacheable chunks.
        codeSplitting: {
          groups: [
            { name: 'supabase', test: /node_modules[\\/]@supabase/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'vendor', test: /node_modules/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'supabase/functions/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
});
