import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// NEXT_PUBLIC_ is accepted too, so the Vercel <-> Supabase integration's
// variables work without renaming. Only public (anon / publishable) keys use these prefixes.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  build: { chunkSizeWarningLimit: 900 },
});
