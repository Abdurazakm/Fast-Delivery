import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import devServiceWorker from './devServiceWorker'


// https://vite.dev/config/
export default defineConfig({
  plugins: [devServiceWorker(), react(), tailwindcss()],
})
