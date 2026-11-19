import { Toaster as SonnerToaster, toast } from 'sonner';

/** Mounted once in AppShellLayout. */
export function Toaster() {
    return <SonnerToaster position="top-right" richColors closeButton duration={5000} />;
}

/** App-wide notifications. Use instead of alert()/window.confirm(). */
export const notify = {
    success: (message: string) => toast.success(message),
    error: (message: string) => toast.error(message),
    info: (message: string) => toast(message),
};
