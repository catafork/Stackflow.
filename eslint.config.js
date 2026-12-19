import js from '@eslint/js'
import react from 'eslint-plugin-react'
import globals from 'globals'
export default [
  { ignores: ['dist/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,jsx}'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { react },
    rules: { 'react/jsx-uses-vars': 'error', 'react/jsx-no-undef': 'error', 'react/jsx-key': 'error' },
  },
]
