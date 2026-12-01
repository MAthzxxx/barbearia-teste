import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { evolutionApiProxyPlugin } from './server/whatsappProxy.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), evolutionApiProxyPlugin()],
  optimizeDeps: {
    include: ['@supabase/supabase-js'],
  },
  server: {
    port: 5173,
    host: true
  }
})
