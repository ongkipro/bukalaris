import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Two cells of one row in the same place lie on top of each other in the phone form of a table (`Table cards`).
const samePlace = ["tick", "photo", "name", "menu", "state", "amount", "fact", "step"].map((place) => {
  const cell = `JSXElement:has(JSXOpeningElement > JSXAttribute[name.name="place"][value.value="${place}"])`;
  return { selector: `JSXElement[openingElement.name.name="TableRow"] > ${cell} ~ ${cell}`, message: `Another cell of this row already has place="${place}"; on a phone they overlap.` };
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  { files: ["src/**/*.tsx"], rules: { "no-restricted-syntax": ["error", ...samePlace] } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
