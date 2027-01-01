import {defineConfig} from 'vite'
export default defineConfig({
  server:{port:5173,strictPort:true,watch:{ignored:['**/originals/**','**/tests/**','**/qa-output/**']}},
  build:{target:'es2022',chunkSizeWarningLimit:2400},
  optimizeDeps:{include:['@babylonjs/core','@babylonjs/loaders/glTF']}
})
