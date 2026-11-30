import { defineConfig } from "@anbcodes/flint/config";

// www.io27.com → io27.com. A worker of its own, so the main site keeps serving its files without code.
// Deploy from this folder: `cd www && flint deploy`.
export default defineConfig({
  worker: {
    name: "io27-www",
    entrypoint: "./src/worker.js",
    domains: ["www.io27.com"],
  },
});
