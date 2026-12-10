import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Any request from the React app that starts with /api
    // is forwarded to the Express server on port 3001.
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
})