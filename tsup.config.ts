import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: true,
  // dist is consumed via `link:` by sibling projects; never leave it empty mid-build.
  clean: false,
  sourcemap: true,
  target: "es2020",
  platform: "neutral",
  treeshake: true,
});
