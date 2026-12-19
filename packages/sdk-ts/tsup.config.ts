import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  platform: "node",
  target: "node18",
  sourcemap: true,
  clean: true,
  // The shared limits are bundled into the JS; the shared wire types are inlined into the
  // .d.ts (via the tsconfig paths below), so the published package has no workspace deps.
  noExternal: [/^@mini-langfuse\/shared/],
  dts: { compilerOptions: { paths: { "@mini-langfuse/shared/*": ["../shared/src/*.ts"] } } },
});
