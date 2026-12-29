import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // wrangler pages dev bundles functions/ here; generated, and gitignored.
    ".wrangler/**",
    // Copies of other repositories, checked there (scripts/verify-mate-sync.mjs).
    "packages/monitoring-engine/src/mate/**",
    "packages/monitoring-engine/src/ds2-next/**",
  ]),
]);

export default eslintConfig;
