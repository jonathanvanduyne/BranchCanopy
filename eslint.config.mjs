// What ESLint looks for: mistakes that Prettier doesn't see. Run: npx eslint@10.17.0 . (nothing else is installed for it).
const known = names => Object.fromEntries(names.map(name => [name, "readonly"]));

export default [
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: known(["console"]) },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "no-undef": "error", // an import that was forgotten: it fails only once that line runs
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" }],
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-dupe-else-if": "error",
      "no-self-assign": "error",
      "no-cond-assign": "error",
      "no-constant-condition": "error",
      "no-unsafe-optional-chaining": "error",
      "no-import-assign": "error",
      "no-const-assign": "error",
      "use-isnan": "error",
      "valid-typeof": "error",
    },
  },
  { files: ["tests/*.mjs", "design/*.mjs"], languageOptions: { globals: known(["URL", "globalThis", "process", "setImmediate", "setTimeout"]) } },
];
