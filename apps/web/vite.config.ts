import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    // Ant Design and rc-* packages are kept in one stable vendor chunk.
    // Splitting their internals with maxSize can break shared constant initialization.
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules[\\/](react|react-dom)[\\/]/,
              priority: 3,
            },
            {
              name: "antd",
              test: /node_modules[\\/](antd|@ant-design|rc-|@rc-component)[\\/]/,
              priority: 2,
            },
            {
              name: "vendor",
              test: /node_modules[\\/]/,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
      "/queues": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
});
