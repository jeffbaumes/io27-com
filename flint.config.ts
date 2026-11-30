import { bindings, defineConfig } from "@anbcodes/flint/config";

export default defineConfig({
  worker: {
    name: "io27",
    entrypoint: "./src/worker.js",
    assets: {
      directory: "./dist",
      notFoundHandling: "404-page",
      runWorkerFirst: ["/api/*"],
    },
    domains: ["io27.com"],
    env: {
      DB: bindings.d1({ name: "io27" }),
      ASSETS: bindings.assets(),
      OPENAI_API_KEY: bindings.secret(),
    },
  },
  build: {
    command: "npm run build",
  },
});
