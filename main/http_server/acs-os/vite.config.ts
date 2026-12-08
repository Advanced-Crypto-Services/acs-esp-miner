/// <reference types="node" />
import { defineConfig, loadEnv } from "vite";
import preact from "@preact/preset-vite";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// https://vitejs.dev/config/
/**
 * The dev server proxies /api to one miner. A silent fallback IP sends every request
 * to the wrong host and shows up only as a 500 in the browser, so stop instead.
 */
function resolveApiTarget(value: string | undefined): string {
  const help =
    "Set VITE_API_URL to the miner's address, for example VITE_API_URL=http://192.168.1.100, " +
    "in .env.development or the shell. See .env.example.";
  if (!value) {
    throw new Error(`VITE_API_URL is not set. ${help}`);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`VITE_API_URL "${value}" is not a valid URL. ${help}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`VITE_API_URL "${value}" must start with http:// or https://. ${help}`);
  }
  return url.origin;
}

export default defineConfig(({ command, mode, isPreview }) => {
  // Load env file based on `mode` in the current directory
  const env = loadEnv(mode, process.cwd());
  const isProd = mode === "production";

  // Only the dev server proxies to a miner; builds and previews need no target.
  const isDevServer = command === "serve" && !isPreview;
  const API_TARGET = isDevServer ? resolveApiTarget(env.VITE_API_URL) : "";
  if (API_TARGET) {
    console.log(`Proxying /api to ${API_TARGET}`);
  }

  const proxyConfig =
    !isProd && API_TARGET
      ? {
          "/api": {
            target: API_TARGET,
            changeOrigin: true,
            secure: false, // Set to false for development with self-signed certs
            // Only enable debug logging in development mode
            configure: (proxy, _options) => {
              proxy.on("error", (err, _req, _res) => {
                console.log("proxy error", err);
              });
              proxy.on("proxyReq", (proxyReq, req, _res) => {
                // Strip headers that can cause 431 errors on ESP32
                const headersToRemove = [
                  "sec-ch-ua",
                  "sec-ch-ua-mobile",
                  "sec-ch-ua-platform",
                  "sec-fetch-site",
                  "sec-fetch-mode",
                  "sec-fetch-dest",
                  "origin",
                  "referer",
                  // The firmware reads no cookies, and the browser sends every localhost cookie
                  // from other dev apps. Headers past about 1.5 KB get a 431 from the miner.
                  "cookie",
                ];

                headersToRemove.forEach((header) => {
                  proxyReq.removeHeader(header);
                });

                // Simplify User-Agent to reduce header size
                proxyReq.setHeader("user-agent", "BitaxeUI/1.0");
                // Set origin to the ESP32's address for proper authentication
                proxyReq.setHeader("origin", API_TARGET);

                console.log("Sending Request to Target:", req.method, req.url);
                console.log("Request Headers:", Object.keys(proxyReq.getHeaders()));
              });
              proxy.on("proxyRes", (proxyRes, req, _res) => {
                console.log("Received Response from Target:", proxyRes.statusCode, req.url);
                console.log("Response Headers:", Object.keys(proxyRes.headers));
              });
            },
          },
        }
      : {};

  return {
    plugins: [preact(), tailwindcss()],
    build: {
      outDir: resolve(__dirname, "dist/acs-os"),
      assetsInlineLimit: 0, // Disable inlining assets
      // Production optimizations
      minify: isProd ? "terser" : false,
      terserOptions: isProd
        ? {
            compress: {
              // Remove console statements in production (except console.error and console.warn)
              drop_console: ["log", "debug", "info"],
              drop_debugger: true,
            },
          }
        : {},
    },
    publicDir: resolve(__dirname, "public"), // Ensure public directory is explicitly set
    server: {
      proxy: proxyConfig,
    },
  };
});
