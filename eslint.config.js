import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', '.planning/**'],
  },
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExportDefaultDeclaration',
          message: 'Default exports are forbidden. Use named exports.',
        },
      ],
    },
  },
  {
    // Config files (eslint, vitest, prettier, etc.) require default exports by convention
    files: ['*.config.{js,ts,mjs,cjs}', 'eslint.config.{js,mjs,cjs}'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
);
