// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'release/**', 'node_modules/**', 'build/**'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      'no-case-declarations': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/prefer-nullish-coalescing': ['error', { ignorePrimitives: { string: true } }], // '' fallbacks are deliberate
      '@typescript-eslint/no-unnecessary-condition': 'off', // defensive checks on untrusted hook data are intentional
      '@typescript-eslint/no-confusing-void-expression': 'off', // `() => render()` shorthand is idiomatic here
      '@typescript-eslint/non-nullable-type-assertion-style': 'off', // `as string` reads as intent; `!` hides it
    },
  },
  {
    files: ['scripts/**/*.mjs', 'build/**/*.cjs', 'eslint.config.mjs', 'vitest.config.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
);
