import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Pure logic and API tests (*.test.ts) run in Node.
// Component tests (*.test.tsx) run in jsdom.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  // tsconfig uses "jsx": "preserve" for Next.js; tests need the JSX compiled.
  oxc: {
    jsx: { runtime: "automatic" },
  },
  test: {
    passWithNoTests: true,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["**/*.test.ts"],
          exclude: ["node_modules/**", ".next/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "components",
          environment: "jsdom",
          include: ["**/*.test.tsx"],
          exclude: ["node_modules/**", ".next/**"],
        },
      },
    ],
  },
});
