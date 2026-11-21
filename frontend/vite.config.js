import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],

  server: {
    port: 5173,

    /**
     * Why this exists: the browser treats localhost:5173 and localhost:5000 as
     * DIFFERENT origins, so a fetch from one to the other is blocked - that is
     * CORS. The usual fix is a `cors` package on the API allowing this origin.
     *
     * This is better. Vite forwards anything starting with /api to the API, so
     * the browser only ever talks to one origin and the problem never arises.
     * It also matches production, where both are served from the same place.
     *
     * The API is never called by absolute URL anywhere in this app - always
     * "/api/...", which works identically in dev and in a built bundle.
     */
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
})
