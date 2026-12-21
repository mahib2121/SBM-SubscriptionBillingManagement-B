import { defineConfig } from "tsup";

export default defineConfig({
    // server.ts -> local startup (npm start), app.ts -> Express handler for Vercel
    entry: ["src/server.ts", "src/app.ts"],
    format: ["esm"],
    target: "esnext",
    outDir: "dist",
    clean: true,
    bundle: true,
    splitting: false,
    sourcemap: true,
    banner: {
        js: `
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
`,
    },
});
