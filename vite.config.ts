import { cloudflare } from "@cloudflare/vite-plugin";
import { responseStoreAdapter } from "@vinext/cloudflare/cache/response-store-adapter";
import vinext from "vinext";
import { defineConfig } from "vite-plus";

/** Generated code and build output: neither formatted nor linted. */
const generated = [
  "convex/_generated/**",
  "next-env.d.ts",
  ".cloudflare/**",
  ".vinext/**",
  ".next*/**",
  "dist/**",
  "data/**",
  "coverage/**",
];

export default defineConfig({
  plugins: [
    vinext({
      cache: responseStoreAdapter({ mode: "self-contained" }),
    }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
  fmt: { ignorePatterns: generated },
  lint: {
    plugins: ["eslint", "typescript", "unicorn", "oxc", "react", "nextjs", "jsx-a11y"],
    ignorePatterns: generated,
    options: { typeAware: true, typeCheck: true },
    // Rules the code was not written against. Turn one on with its fixes.
    rules: {
      "no-useless-escape": "off",
      "no-setter-return": "off",
      "jsx-a11y/click-events-have-key-events": "off",
      "jsx-a11y/label-has-associated-control": "off",
      "jsx-a11y/no-interactive-element-to-noninteractive-role": "off",
      "jsx-a11y/no-noninteractive-element-interactions": "off",
      "jsx-a11y/no-redundant-roles": "off",
      "jsx-a11y/prefer-tag-over-role": "off",
      "unicorn/no-new-array": "off",
      "unicorn/no-useless-spread": "off",
      "unicorn/prefer-string-starts-ends-with": "off",
      "typescript/no-base-to-string": "off",
      "typescript/no-meaningless-void-operator": "off",
      "typescript/no-misused-spread": "off",
      "typescript/no-redundant-type-constituents": "off",
      "typescript/restrict-template-expressions": "off",
    },
    overrides: [
      {
        // bun:test types `expect(...).rejects`, `mock.module` and spied methods
        // in ways these rules misread; tests also mock an element or two bare.
        files: ["__tests__/**"],
        rules: {
          "typescript/await-thenable": "off",
          "typescript/unbound-method": "off",
          "typescript/no-floating-promises": "off",
          "typescript/require-array-sort-compare": "off",
          "jsx-a11y/anchor-has-content": "off",
        },
      },
    ],
  },
});
