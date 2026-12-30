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
    // A copy of another repository, checked there and compared by hash here.
    "packages/monitoring-engine/src/mate/**",
  ]),
]);

export default eslintConfig;
