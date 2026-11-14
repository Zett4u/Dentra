import React, { useState } from 'react';
import { Head, useForm, Link } from '@inertiajs/react';

interface Props {
    token: string;
    email?: string;
}

export default function ResetPassword({ token, email = '' }: Props) {
    const { data, setData, post, processing, errors } = useForm({
        token,
        email,
        password: '',
        password_confirmation: '',
    });

    const [showPassword, setShowPassword] = useState(false);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        post('/reset-password');
    };

    return (
        <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
            <Head title="Reset Password — DENTRA V2" />

            <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
                <div className="inline-flex items-center justify-center h-12 w-12 rounded-2xl bg-[#122a50] text-white shadow-md shadow-[#122a50]/20 mb-4">
                    <i className="bi bi-shield-lock text-xl" />
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 font-sans">
                    Establish New Password
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                    Enter and confirm your new secure account password
                </p>
            </div>

            <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
                <div className="bg-white py-8 px-6 shadow-sm border border-slate-200 rounded-2xl sm:px-10">
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                                Email Address
                            </label>
                            <input
                                type="email"
                                value={data.email}
                                onChange={(e) => setData('email', e.target.value)}
                                required
                                className="w-full text-xs rounded-xl border border-slate-200 px-3.5 py-2.5 bg-slate-50 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                placeholder="name@clinic.com"
                            />
                            {errors.email && (
                                <p className="mt-1 text-xs text-rose-600 font-medium">{errors.email}</p>
                            )}
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                                New Password
                            </label>
                            <div className="relative">
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    value={data.password}
                                    onChange={(e) => setData('password', e.target.value)}
                                    required
                                    className="w-full text-xs rounded-xl border border-slate-200 pl-3.5 pr-10 py-2.5 text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                    placeholder="At least 8 chars with mixed case & numbers"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 text-xs"
                                    aria-label="Toggle password visibility"
                                >
                                    <i className={`bi ${showPassword ? 'bi-eye-slash' : 'bi-eye'}`} />
                                </button>
                            </div>
                            {errors.password && (
                                <p className="mt-1 text-xs text-rose-600 font-medium">{errors.password}</p>
                            )}
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                                Confirm New Password
                            </label>
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={data.password_confirmation}
                                onChange={(e) => setData('password_confirmation', e.target.value)}
                                required
                                className="w-full text-xs rounded-xl border border-slate-200 px-3.5 py-2.5 text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                placeholder="Re-enter password"
                            />
                            {errors.password_confirmation && (
                                <p className="mt-1 text-xs text-rose-600 font-medium">{errors.password_confirmation}</p>
                            )}
                        </div>

                        <div className="pt-2">
                            <button
                                type="submit"
                                disabled={processing}
                                className="w-full flex justify-center items-center gap-2 py-2.5 px-4 border border-transparent rounded-xl text-xs font-bold text-white bg-[#122a50] hover:bg-[#1b3d73] transition-colors disabled:opacity-50 cursor-pointer shadow-sm"
                            >
                                {processing ? (
                                    <>
                                        <i className="bi bi-arrow-repeat animate-spin text-sm" />
                                        <span>Saving Password...</span>
                                    </>
                                ) : (
                                    <>
                                        <i className="bi bi-check2-circle text-sm" />
                                        <span>Reset &amp; Activate Password</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </form>

                    <div className="mt-6 border-t border-slate-100 pt-4 text-center">
                        <Link
                            href="/login"
                            className="text-xs font-semibold text-[#122a50] hover:text-[#1b3d73] no-underline inline-flex items-center gap-1.5"
                        >
                            <i className="bi bi-arrow-left" />
                            <span>Return to Sign In</span>
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
}

