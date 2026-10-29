import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
    {
        ignores: [
            'vendor/**',
            'node_modules/**',
            'public/build/**',
            'storage/**',
            'bootstrap/cache/**',
            'resources/js/app.js',
            'resources/js/bootstrap.js',
        ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ['resources/js/**/*.{ts,tsx}'],
        plugins: {
            'react-hooks': reactHooks,
        },
        rules: {
            ...reactHooks.configs.recommended.rules,
            '@typescript-eslint/no-unused-vars': [
                'error',
                { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
            ],
            '@typescript-eslint/explicit-function-return-type': 'off',
            'no-restricted-properties': [
                'error',
                {
                    object: 'window',
                    property: 'localStorage',
                    message: 'ADR-002 Security Rule: Never store tokens or sensitive clinic data in localStorage.',
                },
                {
                    object: 'window',
                    property: 'sessionStorage',
                    message: 'ADR-002 Security Rule: Never store tokens or sensitive clinic data in sessionStorage.',
                },
            ],
            'no-restricted-globals': [
                'error',
                {
                    name: 'localStorage',
                    message: 'ADR-002 Security Rule: Never store tokens or sensitive clinic data in localStorage.',
                },
                {
                    name: 'sessionStorage',
                    message: 'ADR-002 Security Rule: Never store tokens or sensitive clinic data in sessionStorage.',
                },
            ],
        },
    }
);

