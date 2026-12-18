import globals from 'globals';

// Loose, practical rules for this codebase: browser scripts share state via
// window globals (no bundler / ES modules yet), Node scripts are CommonJS.
export default [
  {
    ignores: ['node_modules/**', 'assets/data/**', 'test-results/**', 'playwright-report/**'],
  },
  {
    files: ['assets/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        lucide: 'readonly',
        tailwind: 'readonly',
        module: 'readonly', // UMD guards in shared modules
        exports: 'readonly',
        // Cross-file globals defined by sibling browser scripts
        loadTdcc0050: 'readonly',
        loadTwChips: 'readonly',
        fillTwInstColumn: 'readonly',
      },
    },
    rules: {
      'no-undef': 'warn',
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-redeclare': 'warn',
      eqeqeq: ['warn', 'smart'],
      'no-var': 'off',
    },
  },
  {
    files: ['scripts/**/*.cjs', 'tests/**/*.cjs', 'e2e/**/*.cjs', 'api/**/*.js', 'playwright.config.cjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.browser }, // e2e evaluate() runs in page context
    },
    rules: {
      'no-undef': 'warn',
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      eqeqeq: ['warn', 'smart'],
    },
  },
];
