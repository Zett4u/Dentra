import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
    plugins: [
        laravel({
            input: ['resources/css/app.css', 'resources/js/app.js', 'resources/js/app.tsx'],
            refresh: true,
        }),
        react(),
        tailwindcss(),
    ],
    resolve: {
        alias: {
            '@': '/resources/js',
        },
    },
    build: {
        rollupOptions: {
            output: {
                manualChunks(id) {
                    if (
                        id.includes('node_modules/motion/') ||
                        id.includes('node_modules/framer-motion/') ||
                        id.includes('node_modules/lucide-react/') ||
                        id.includes('node_modules/@radix-ui/') ||
                        id.includes('node_modules/@tanstack/') ||
                        id.includes('/resources/js/Components/framework/') ||
                        id.includes('/resources/js/Components/ui/DataTable') ||
                        id.includes('/resources/js/Components/ui/TableToolbar') ||
                        id.includes('/resources/js/Components/ui/TablePagination') ||
                        id.includes('/resources/js/Components/ui/StatusBadge') ||
                        id.includes('/resources/js/Components/ui/RowActionMenu') ||
                        id.includes('/resources/js/Components/ui/Modal') ||
                        id.includes('/resources/js/Components/ui/ConfirmDialog') ||
                        id.includes('/resources/js/Components/ui/Drawer') ||
                        id.includes('/resources/js/Components/ui/CustomSelect') ||
                        id.includes('/resources/js/Components/ui/ExpandableSearchBar')
                    ) {
                        return 'vendor-ui';
                    }
                },
            },
        },
    },
    server: {
        watch: {
            ignored: ['**/storage/framework/views/**'],
        },
    },
});
