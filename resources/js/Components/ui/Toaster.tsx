import { Toaster as SonnerToaster, toast } from 'sonner';

/** Mounted once in AppShellLayout. */
export function Toaster() {
    return (
        <SonnerToaster
            position="top-right"
            richColors
            closeButton
            duration={4500}
            offset={16}
            mobileOffset={{ top: 12, left: 12, right: 12 }}
            toastOptions={{
                classNames: {
                    toast: 'rounded-xl border border-slate-200 shadow-lg font-sans text-sm',
                    title: 'font-semibold text-[#122a50]',
                    description: 'text-xs text-slate-600',
                    closeButton: 'border-slate-200 bg-white text-slate-500 hover:text-[#122a50]',
                },
            }}
        />
    );
}

/** App-wide notifications. Use instead of alert()/window.confirm(). */
export const notify = {
    success: (message: string) => toast.success(message),
    error: (message: string) => toast.error(message),
    warning: (message: string) => toast.warning(message),
    info: (message: string) => toast(message),
    loading: (message: string) => toast.loading(message),
    dismiss: (id?: string | number) => toast.dismiss(id),
};
