import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";
import { availableParallelism } from "node:os";
import { visualizer } from "rollup-plugin-visualizer";

export default defineConfig({
  plugins: [
    react(),
    // Only active for `ANALYZE=true npm run build` — writes a treemap of
    // the production bundle instead of running on every normal build.
    ...(process.env.ANALYZE === "true"
      ? [visualizer({ filename: "dist/bundle-stats.html", gzipSize: true, brotliSize: true })]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  // Deps imported ONLY from lazy chunks / dynamic imports are invisible to
  // Vite's startup scan. Hitting them mid-session forces a re-optimize, and any
  // open tab then 504s ("Outdated Optimize Dep") on its old ?v= hash, which
  // breaks every lazy page that needs them. Pre-bundle them up front.
  optimizeDeps: {
    include: ["dompurify"],
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // fallow-ignore-next-line complexity
        manualChunks(id) {
          if (id.includes("node_modules")) {
            // React is shared by recharts and the whole shell. Without its own
            // chunk the bundler folds it into vendor-recharts, which then loads
            // (111KB gz) on every page, login included.
            if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id))
              return "vendor-react";
            // Same for clsx (cn(), cva).
            if (/[\\/]node_modules[\\/]clsx[\\/]/.test(id)) return "vendor-clsx";
            if (id.includes("recharts")) return "vendor-recharts";
            if (id.includes("date-fns")) return "vendor-date-fns";
            if (id.includes("framer-motion")) return "vendor-framer";
            if (id.includes("lucide-react")) return "vendor-lucide";
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    // Each file still gets its own VM context, but jsdom is not rebuilt per file: 768 s -> 62 s (audit L7).
    // Tests must not redefine window.location (see src/lib/pageNavigation.ts).
    pool: "vmThreads",
    // Run mode defaults to one worker per core. On a 16-core dev box that starves workers
    // (vmThreads recycles one with a full GC that stalls its siblings, so even synchronous
    // tests hit 5 s): 8 workers ran green and faster (130 s, 9 timeouts -> 86 s, 0) (F-9-01).
    // Cap the count, never halve it: "50%" left a 4-vCPU CI runner 2 workers, each allowed
    // half the RAM before recycling (vmMemoryLimit = 1/maxWorkers), and one crashed there.
    // vmForks was tried and rejected: a fork crashed natively on Windows and TZ leaked.
    maxWorkers: Math.min(8, availableParallelism()),
    setupFiles: ["./src/setupTests.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["**/e2e/**", "node_modules/**", "dist/**"],
    // `npm test -- --coverage` (CI) reads this block. The `json` reporter must stay:
    // the CI fallow step consumes coverage/coverage-final.json.
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "lcov"],
      reportsDirectory: "./coverage",
      exclude: [
        "node_modules/**",
        "dist/**",
        "src/test/**",
        "src/setupTests.ts",
        "**/*.test.{ts,tsx}",
        "**/*.config.{ts,js}",
      ],
    },
  },
});
