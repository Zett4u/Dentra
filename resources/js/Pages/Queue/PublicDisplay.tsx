import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';

export interface ServingTicket {
    id: number;
    queue_code: string;
    queue_number: number;
    status: 'called' | 'seated' | 'current';
    patient_name?: string;
    patient_public_name?: string;
    dentist_name: string;
    room_name?: string;
    instruction?: string;
    is_walk_in: boolean;
    started_at: string | null;
}

export interface WaitingTicket {
    id: number;
    queue_code: string;
    queue_number: number;
    position: number;
    status: 'waiting' | 'pending';
    patient_name?: string;
    patient_public_name?: string;
    dentist_name: string;
    is_walk_in: boolean;
    appointment_time?: string | null;
    check_in_time: string | null;
}

export interface PublicDisplayProps {
    clinicName?: string;
    branchName?: string;
    branchTimezone?: string;
    todayDate?: string;
    todayDateFormatted?: string;
    servingTickets?: ServingTicket[];
    waitingTickets?: WaitingTicket[];
    appointedTickets?: WaitingTicket[];
    walkInTickets?: WaitingTicket[];
    stats?: {
        serving_count: number;
        waiting_count: number;
        appointed_count?: number;
        walkin_count?: number;
        completed_count: number;
    };
}

const CALLING_PAGE_SIZE = 4;
const QUEUE_PAGE_SIZE = 6;
const PAGE_ROTATION_MS = 6000;

export default function PublicDisplay({
    clinicName = 'DENTRA DENTAL CLINIC',
    branchName = 'Main Clinic Branch',
    branchTimezone = 'Asia/Manila',
    todayDate = '',
    todayDateFormatted = '',
    servingTickets: initialServing = [],
    waitingTickets: initialWaiting = [],
    appointedTickets: initialAppointed = [],
    walkInTickets: initialWalkIn = [],
    stats: initialStats = { serving_count: 0, waiting_count: 0, appointed_count: 0, walkin_count: 0, completed_count: 0 },
}: PublicDisplayProps) {
    const [servingTickets, setServingTickets] = useState<ServingTicket[]>(initialServing);
    const [waitingTickets, setWaitingTickets] = useState<WaitingTicket[]>(initialWaiting);
    const [appointedTickets, setAppointedTickets] = useState<WaitingTicket[]>(initialAppointed);
    const [walkInTickets, setWalkInTickets] = useState<WaitingTicket[]>(initialWalkIn);
    const [stats, setStats] = useState(initialStats);
    const [currentTime, setCurrentTime] = useState<string>('');
    const [audioEnabled, setAudioEnabled] = useState<boolean>(false);
    const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
    const [isPollConnected, setIsPollConnected] = useState<boolean>(true);
    const [isSseActive, setIsSseActive] = useState<boolean>(false);

    const cleanClinicName = useMemo(() => {
        return (clinicName || 'DENTRA DENTAL CLINIC')
            .replace(/\s*\(dev\)/gi, '')
            .replace(/\s*\[dev\]/gi, '')
            .replace(/\s*-\s*dev\b/gi, '')
            .trim();
    }, [clinicName]);

    const cleanBranchName = useMemo(() => {
        return (branchName || 'Main Clinic Branch')
            .replace(/\s*\(dev\)/gi, '')
            .replace(/\s*\[dev\]/gi, '')
            .replace(/\s*-\s*dev\b/gi, '')
            .trim();
    }, [branchName]);

    // Auto-rotating page indices when items exceed visible fitted rows
    const [callingPage, setCallingPage] = useState<number>(0);
    const [appointedPage, setAppointedPage] = useState<number>(0);
    const [walkInPage, setWalkInPage] = useState<number>(0);

    const prevServingCodesRef = useRef<string[]>(initialServing.map((t) => t.queue_code));
    const audioEnabledRef = useRef<boolean>(false);
    const audioCtxRef = useRef<AudioContext | null>(null);

    // Derived appointed and walk-in ticket lists
    const effectiveAppointed = useMemo(() => {
        if (appointedTickets && appointedTickets.length > 0) return appointedTickets;
        return waitingTickets
            .filter((t) => !t.is_walk_in)
            .map((t, idx) => ({ ...t, position: idx + 1 }));
    }, [appointedTickets, waitingTickets]);

    const effectiveWalkIns = useMemo(() => {
        if (walkInTickets && walkInTickets.length > 0) return walkInTickets;
        return waitingTickets
            .filter((t) => t.is_walk_in)
            .map((t, idx) => ({ ...t, position: idx + 1 }));
    }, [walkInTickets, waitingTickets]);

    // Total pages for fitted row slices
    const totalCallingPages = Math.max(1, Math.ceil(servingTickets.length / CALLING_PAGE_SIZE));
    const totalAppointedPages = Math.max(1, Math.ceil(effectiveAppointed.length / QUEUE_PAGE_SIZE));
    const totalWalkInPages = Math.max(1, Math.ceil(effectiveWalkIns.length / QUEUE_PAGE_SIZE));

    const safeCallingPage = callingPage % totalCallingPages;
    const safeAppointedPage = appointedPage % totalAppointedPages;
    const safeWalkInPage = walkInPage % totalWalkInPages;

    const visibleCallingTickets = useMemo(() => {
        const start = safeCallingPage * CALLING_PAGE_SIZE;
        return servingTickets.slice(start, start + CALLING_PAGE_SIZE);
    }, [servingTickets, safeCallingPage]);

    const visibleAppointedTickets = useMemo(() => {
        const start = safeAppointedPage * QUEUE_PAGE_SIZE;
        return effectiveAppointed.slice(start, start + QUEUE_PAGE_SIZE);
    }, [effectiveAppointed, safeAppointedPage]);

    const visibleWalkInTickets = useMemo(() => {
        const start = safeWalkInPage * QUEUE_PAGE_SIZE;
        return effectiveWalkIns.slice(start, start + QUEUE_PAGE_SIZE);
    }, [effectiveWalkIns, safeWalkInPage]);

    // Auto-rotate pages when items exceed a single fitted screen
    useEffect(() => {
        if (totalCallingPages <= 1 && totalAppointedPages <= 1 && totalWalkInPages <= 1) {
            return;
        }
        const rotationTimer = setInterval(() => {
            if (totalCallingPages > 1) {
                setCallingPage((p) => (p + 1) % totalCallingPages);
            }
            if (totalAppointedPages > 1) {
                setAppointedPage((p) => (p + 1) % totalAppointedPages);
            }
            if (totalWalkInPages > 1) {
                setWalkInPage((p) => (p + 1) % totalWalkInPages);
            }
        }, PAGE_ROTATION_MS);

        return () => clearInterval(rotationTimer);
    }, [totalCallingPages, totalAppointedPages, totalWalkInPages]);

    // Close AudioContext on unmount
    useEffect(() => {
        return () => {
            if (audioCtxRef.current) {
                audioCtxRef.current.close().catch(() => {});
                audioCtxRef.current = null;
            }
        };
    }, []);

    // Live Digital Clock localized to branchTimezone
    useEffect(() => {
        const effectiveTimeZone = branchTimezone?.trim() || 'Asia/Manila';
        const updateClock = () => {
            const now = new Date();
            try {
                setCurrentTime(
                    now.toLocaleTimeString('en-US', {
                        timeZone: effectiveTimeZone,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        hour12: true,
                    })
                );
            } catch {
                setCurrentTime(
                    now.toLocaleTimeString('en-US', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        hour12: true,
                    })
                );
            }
        };
        updateClock();
        const timer = setInterval(updateClock, 1000);
        return () => clearInterval(timer);
    }, [branchTimezone]);

    // Sync fullscreen state
    useEffect(() => {
        const handleFullscreenChange = () => {
            setIsFullscreen(Boolean(document.fullscreenElement));
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
        };
    }, []);

    // Web Audio Synthesized Chime (Two-tone Ding-Dong: D5 -> A5)
    const playChime = useCallback((force = false) => {
        if (!force && !audioEnabledRef.current) return;
        try {
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!AudioCtx) return;

            if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
                audioCtxRef.current = new AudioCtx();
            }
            const ctx = audioCtxRef.current;
            if (ctx.state === 'suspended') {
                void ctx.resume().catch(() => {});
            }

            const playTone = (freq: number, startTime: number, duration: number) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();

                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, startTime);

                gain.gain.setValueAtTime(0.001, startTime);
                gain.gain.exponentialRampToValueAtTime(0.35, startTime + 0.05);
                gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

                osc.connect(gain);
                gain.connect(ctx.destination);

                osc.start(startTime);
                osc.stop(startTime + duration);
            };

            const now = ctx.currentTime;
            playTone(587.33, now, 0.4); // D5
            playTone(880.0, now + 0.25, 0.6); // A5
        } catch {
            // AudioContext restricted or unavailable
        }
    }, []);

    const isRefreshingRef = useRef(false);

    // Refresh state from Zero-PHI public poll endpoint (non-overlapping)
    const refreshQueue = useCallback(async () => {
        if (isRefreshingRef.current) return;
        isRefreshingRef.current = true;
        try {
            const stateUrl = window.location.pathname.startsWith('/display/')
                ? `${window.location.pathname}/state`
                : '/app/queue/public-display/state';

            const res = await axios.get(stateUrl);
            if (res.data && (res.data.success || Array.isArray(res.data.servingTickets))) {
                const newServing: ServingTicket[] = res.data.servingTickets || [];
                const newWaiting: WaitingTicket[] = res.data.waitingTickets || [];
                const newAppointed: WaitingTicket[] = res.data.appointedTickets || [];
                const newWalkIn: WaitingTicket[] = res.data.walkInTickets || [];

                // Check for newly arriving calling tickets to trigger chime
                const newCodes = newServing.map((t) => t.queue_code);
                const hasNewServing = newCodes.some((code) => !prevServingCodesRef.current.includes(code));
                if (hasNewServing) {
                    playChime();
                }
                prevServingCodesRef.current = newCodes;

                setServingTickets(newServing);
                setWaitingTickets(newWaiting);
                setAppointedTickets(newAppointed);
                setWalkInTickets(newWalkIn);
                if (res.data.stats) {
                    setStats(res.data.stats);
                }
                setIsPollConnected(true);
            }
        } catch {
            setIsPollConnected(false);
        } finally {
            isRefreshingRef.current = false;
        }
    }, [playChime]);

    // Real-Time Server-Sent Events (SSE) Connection to Reception & Doctor Command Center
    useEffect(() => {
        if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
            return;
        }
        if (window.location.pathname.startsWith('/display/')) {
            return;
        }

        let es: EventSource | null = null;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let isMounted = true;
        let authStopped = false;
        let retryAttempt = 0;

        const closeEs = () => {
            if (es) {
                try {
                    es.close();
                } catch {
                    // Safe close
                }
                es = null;
            }
        };

        const connectSse = () => {
            if (!isMounted || authStopped) return;
            closeEs();
            try {
                es = new EventSource('/app/calendar/stream', { withCredentials: true });
                es.addEventListener('calendar.ready', () => {
                    if (isMounted) {
                        retryAttempt = 0;
                        setIsSseActive(true);
                        setIsPollConnected(true);
                    }
                });
                es.addEventListener('calendar.changed', () => {
                    if (isMounted) {
                        void refreshQueue();
                    }
                });
                es.addEventListener('calendar.resync_required', () => {
                    if (isMounted) {
                        void refreshQueue();
                    }
                });
                es.addEventListener('calendar.rotate', () => {
                    closeEs();
                    if (isMounted && !authStopped && document.visibilityState !== 'hidden') {
                        retryAttempt = 0;
                        reconnectTimer = setTimeout(connectSse, 300);
                    }
                });
                es.addEventListener('calendar.unauthorized', () => {
                    authStopped = true;
                    closeEs();
                    if (isMounted) {
                        setIsSseActive(false);
                    }
                });
                es.onerror = () => {
                    closeEs();
                    if (!isMounted || authStopped) return;
                    setIsSseActive(false);
                    retryAttempt += 1;
                    if (retryAttempt > 5 || document.visibilityState === 'hidden') return;
                    const delay = Math.min(30000, 3000 * Math.pow(2, retryAttempt - 1)) + Math.random() * 500;
                    reconnectTimer = setTimeout(connectSse, delay);
                };
            } catch {
                if (isMounted) {
                    setIsSseActive(false);
                }
            }
        };

        connectSse();

        return () => {
            isMounted = false;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            closeEs();
        };
    }, [refreshQueue]);

    // Bounded Fallback Poll Loop: inactive while live SSE is delivering updates; pauses when tab is hidden.
    useEffect(() => {
        if (isSseActive) {
            return;
        }
        const pollTimer = setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            void refreshQueue();
        }, 30000);

        return () => {
            clearInterval(pollTimer);
        };
    }, [isSseActive, refreshQueue]);

    const toggleFullscreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
        } else {
            document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
        }
    };

    useEffect(() => {
        const handleFullscreenChange = () => {
            setIsFullscreen(Boolean(document.fullscreenElement));
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
        };
    }, []);

    const formattedDate = todayDateFormatted || todayDate?.toUpperCase() || 'TODAY';

    return (
        <div className="h-screen max-h-screen bg-[#f1f5f9] text-slate-900 flex flex-col font-sans select-none antialiased overflow-hidden">
            <Head title={`Live Waiting Screen — ${cleanClinicName}`} />

            {/* ═══════════════════════════════════════════════════════════
                1. FULL-WIDTH HEADER (CLEAN ACCESSIBLE LIGHT MODE)
                ═══════════════════════════════════════════════════════════ */}
            <header className="border-b-2 border-slate-200 bg-white px-6 py-3 flex flex-wrap items-center justify-between gap-4 shadow-xs z-20 shrink-0">
                <div className="flex items-center gap-4">
                    <div
                        className="h-12 w-12 rounded-2xl bg-[#122a50] flex items-center justify-center text-[#c5a059] font-black text-xl shadow-sm shrink-0"
                        aria-hidden="true"
                    >
                        D
                    </div>
                    <div>
                        <h1 className="text-xl md:text-2xl font-black tracking-tight text-[#0f172a] uppercase font-sans leading-tight">
                            {cleanClinicName}
                        </h1>
                        <div className="flex items-center gap-2 text-xs md:text-sm text-slate-600 font-bold tracking-wide">
                            <span className="inline-flex items-center gap-1 text-teal-700">
                                <i className="bi bi-geo-alt-fill text-xs" aria-hidden="true" />
                                {cleanBranchName}
                            </span>
                            <span className="text-slate-300">&bull;</span>
                            <span className="text-slate-600 tracking-wider uppercase">{formattedDate}</span>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {/* Live Indicator */}
                    <div
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-extrabold tracking-wider uppercase ${
                            isPollConnected
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : 'bg-amber-50 border-amber-300 text-amber-800'
                        }`}
                        title={isPollConnected ? 'Live Queue Active' : 'Reconnecting to Clinic Queue...'}
                    >
                        <span
                            className={`h-2.5 w-2.5 rounded-full ${
                                isPollConnected ? 'bg-emerald-600 animate-ping' : 'bg-amber-600 animate-pulse'
                            }`}
                            aria-hidden="true"
                        />
                        <span>LIVE</span>
                    </div>

                    {/* High-Contrast Clock Display */}
                    <div className="px-4 py-1.5 rounded-xl bg-[#122a50] text-white font-mono tabular-nums text-lg md:text-xl font-black tracking-widest shadow-xs">
                        {currentTime || '—'}
                    </div>

                    {/* Audio Chime Toggle */}
                    <button
                        type="button"
                        onClick={() => {
                            const next = !audioEnabled;
                            audioEnabledRef.current = next;
                            setAudioEnabled(next);
                            if (next) playChime(true);
                        }}
                        aria-pressed={audioEnabled}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122a50] flex items-center gap-1.5 ${
                            audioEnabled
                                ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                : 'bg-slate-100 text-slate-700 border-slate-300 hover:text-slate-950 hover:bg-slate-200'
                        }`}
                        title={audioEnabled ? 'Audio Chime Enabled (Ding-Dong on Call)' : 'Click to Enable Audio Chime on Patient Call'}
                    >
                        <i className={`bi ${audioEnabled ? 'bi-bell-fill text-amber-600' : 'bi-bell-slash text-slate-500'}`} aria-hidden="true" />
                        <span>{audioEnabled ? 'Sound On' : 'Muted'}</span>
                    </button>

                    {/* Fullscreen Button — Hides automatically when fullscreen is active */}
                    {!isFullscreen && (
                        <button
                            type="button"
                            onClick={toggleFullscreen}
                            aria-pressed={isFullscreen}
                            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors border border-slate-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122a50] flex items-center gap-1.5"
                            title="Enter TV Fullscreen Mode"
                        >
                            <i
                                className="bi bi-arrows-fullscreen text-slate-700"
                                aria-hidden="true"
                            />
                            <span>Fullscreen</span>
                        </button>
                    )}
                </div>
            </header>

            {/* ═══════════════════════════════════════════════════════════
                2. MAIN STAGE (16:9 TV GRID — HIGH-CONTRAST LIGHT MODE)
                Left: NOW CALLING (lg:col-span-5, Horizontal Rows, Proceed to Enter Room)
                Right: APPOINTED & WALK-IN Waiting Columns (lg:col-span-7, Generous Width)
                ═══════════════════════════════════════════════════════════ */}
            <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 p-4 md:p-5 overflow-hidden min-h-0">
                {/* ─────────────────────────────────────────────────────────
                    LEFT HERO: NOW CALLING (STACKED HORIZONTAL ROWS)
                    High-legibility rows for all ages & low eyesight
                    ───────────────────────────────────────────────────────── */}
                <section
                    aria-label="Now Calling Panel"
                    className="lg:col-span-5 flex flex-col rounded-3xl bg-white border-2 border-slate-200 shadow-md overflow-hidden min-h-0"
                >
                    {/* Hero Header */}
                    <div className="bg-[#122a50] px-5 py-3.5 flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-3">
                            <span className="relative flex h-4 w-4">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-300 opacity-75" />
                                <span className="relative inline-flex rounded-full h-4 w-4 bg-amber-400" />
                            </span>
                            <h2 className="text-xl md:text-2xl font-black tracking-wider text-white uppercase font-sans">
                                NOW CALLING
                            </h2>
                        </div>
                        <div className="flex items-center gap-2.5">
                            {totalCallingPages > 1 && (
                                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white text-xs font-bold">
                                    <span>Page {safeCallingPage + 1} / {totalCallingPages}</span>
                                </div>
                            )}
                            {/* High-Contrast Bold Readable Active Calls Badge */}
                            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white text-[#122a50] font-black text-xs sm:text-sm tracking-wider uppercase shadow-xs">
                                <span className="relative flex h-2.5 w-2.5">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                                </span>
                                <span>
                                    {servingTickets.length === 0
                                        ? 'STANDBY'
                                        : `${servingTickets.length} ACTIVE ${servingTickets.length === 1 ? 'CALL' : 'CALLS'}`}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Calling Content Stage — Stacked Horizontal Rows (No Scrollbars) */}
                    <div className="flex-1 p-4 md:p-5 overflow-hidden flex flex-col justify-start gap-3.5 min-h-0 bg-slate-50/60">
                        {servingTickets.length === 0 ? (
                            /* State: NO ACTIVE CALLS */
                            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center rounded-2xl bg-white border-2 border-dashed border-slate-300">
                                <div className="h-20 w-20 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-3xl text-teal-700 mb-4">
                                    <i className="bi bi-heart-pulse" aria-hidden="true" />
                                </div>
                                <h3 className="text-2xl md:text-3xl font-black text-slate-900 uppercase tracking-wide mb-2">
                                    NO ACTIVE CALLS
                                </h3>
                                <p className="text-base md:text-lg text-slate-600 font-bold tracking-wide max-w-md">
                                    PLEASE WAIT FOR YOUR NAME TO BE CALLED.
                                </p>
                            </div>
                        ) : (
                            /* State: Stacked Horizontal Calling Rows */
                            <div className="flex flex-col gap-3.5 h-full justify-start min-h-0">
                                {visibleCallingTickets.map((ticket) => {
                                    const publicName = ticket.patient_public_name || ticket.patient_name || 'PATIENT';

                                    return (
                                        <div
                                            key={ticket.id}
                                            className="rounded-2xl bg-white border-2 border-slate-200/90 hover:border-slate-300 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0"
                                        >
                                            <span className="sr-only">{ticket.queue_code}</span>

                                            {/* Left: Calling Badges, Huge Patient Name, Attending Doctor */}
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2 mb-1 flex-wrap">
                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black tracking-wider uppercase bg-emerald-600 text-white shadow-2xs">
                                                        <i className="bi bi-megaphone-fill text-[10px]" aria-hidden="true" />
                                                        CALLING NOW
                                                    </span>
                                                    <span
                                                        className={`text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                                            ticket.is_walk_in
                                                                ? 'bg-amber-50 text-amber-900 border-amber-300'
                                                                : 'bg-teal-50 text-teal-900 border-teal-300'
                                                        }`}
                                                    >
                                                        {ticket.is_walk_in ? 'Walk-in' : 'Appointment'}
                                                    </span>
                                                </div>

                                                {/* Extra-Large High-Contrast Patient Name for Low-Vision Accessibility */}
                                                <div className="text-2xl sm:text-3xl lg:text-[34px] font-black text-[#0f172a] tracking-tight font-sans leading-tight">
                                                    {publicName}
                                                </div>

                                                {/* Attending Doctor */}
                                                <div className="mt-1 flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-slate-700">
                                                    <i className="bi bi-person-badge-fill text-[#122a50]" aria-hidden="true" />
                                                    <span>{ticket.dentist_name}</span>
                                                </div>
                                            </div>

                                            {/* Right: Clean Action Instruction (Proceed to Enter Room) */}
                                            <div className="shrink-0 flex items-center justify-start md:justify-end">
                                                <div className="px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm tracking-wider uppercase shadow-xs text-center flex items-center gap-2">
                                                    <i className="bi bi-door-open-fill text-white text-base" aria-hidden="true" />
                                                    <span>PROCEED TO ROOM</span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Multi-page footer indicator if > 4 doctors calling */}
                    {totalCallingPages > 1 && (
                        <div className="px-6 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between text-xs font-bold text-slate-600 shrink-0">
                            <span>
                                Showing calls {safeCallingPage * CALLING_PAGE_SIZE + 1}–{Math.min((safeCallingPage + 1) * CALLING_PAGE_SIZE, servingTickets.length)} of {servingTickets.length}
                            </span>
                            <div className="flex items-center gap-1.5">
                                {Array.from({ length: totalCallingPages }, (_, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => setCallingPage(idx)}
                                        aria-label={`Calling page ${idx + 1}`}
                                        className={`h-2.5 rounded-full transition-all cursor-pointer ${
                                            idx === safeCallingPage ? 'w-6 bg-[#122a50]' : 'w-2.5 bg-slate-300 hover:bg-slate-400'
                                        }`}
                                    />
                                ))}
                            </div>
                        </div>
                    )}
                </section>

                {/* ─────────────────────────────────────────────────────────
                    RIGHT SIDE: TWO QUEUE COLUMNS ("APPOINTED" & "WALK-IN")
                    Fitted 6 rows per column page, Generous Width (lg:col-span-7)
                    ───────────────────────────────────────────────────────── */}
                <section
                    aria-label="Queue Waiting Columns"
                    className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4.5 min-h-0 overflow-hidden"
                >
                    {/* COLUMN 1: APPOINTED */}
                    <div className="flex flex-col rounded-3xl bg-white border-2 border-slate-200 shadow-md overflow-hidden min-h-0">
                        {/* Column Header: Unified DENTRA Navy with Teal Indicator */}
                        <div className="bg-[#122a50] px-4 py-3.5 flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-2">
                                <span className="h-2.5 w-2.5 rounded-full bg-teal-400" aria-hidden="true" />
                                <h3 className="text-base font-black tracking-wider text-white uppercase">
                                    APPOINTED
                                </h3>
                            </div>
                            <div className="flex items-center gap-2">
                                {totalAppointedPages > 1 && (
                                    <span className="text-[11px] font-bold text-white/80 bg-white/10 px-2 py-0.5 rounded-full">
                                        {safeAppointedPage + 1}/{totalAppointedPages}
                                    </span>
                                )}
                                <span className="text-xs font-black font-mono text-[#122a50] bg-teal-300 px-2.5 py-0.5 rounded-full shadow-2xs">
                                    {effectiveAppointed.length}
                                </span>
                            </div>
                        </div>

                        {/* Fitted Rows List (Max 6 per page, no scrollbars, no ticket code) */}
                        <div className="flex-1 p-3 overflow-hidden flex flex-col justify-start gap-2.5 min-h-0 bg-slate-50/50">
                            {effectiveAppointed.length === 0 ? (
                                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-500">
                                    <i className="bi bi-check2-circle text-3xl text-slate-400 mb-1.5" aria-hidden="true" />
                                    <span className="text-sm font-bold">No appointed patients waiting</span>
                                </div>
                            ) : (
                                visibleAppointedTickets.map((ticket, index) => {
                                    const publicName = ticket.patient_public_name || ticket.patient_name || 'PATIENT';
                                    const timeDisplay = ticket.appointment_time || ticket.check_in_time || '—';
                                    const pos = ticket.position || safeAppointedPage * QUEUE_PAGE_SIZE + index + 1;

                                    return (
                                        <div
                                            key={ticket.id}
                                            className="p-3.5 rounded-2xl bg-white border border-slate-200/90 hover:border-slate-300 flex items-center justify-between gap-3 shadow-2xs shrink-0"
                                        >
                                            <span className="sr-only">{ticket.queue_code}</span>
                                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                                <div className="h-9 w-9 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 flex items-center justify-center font-mono text-sm font-black shrink-0 shadow-2xs">
                                                    #{pos}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-base sm:text-lg font-black text-[#0f172a] tracking-tight leading-tight">
                                                        {publicName}
                                                    </div>
                                                    <div className="text-xs font-bold text-slate-500 truncate mt-0.5">
                                                        {ticket.dentist_name || 'Attending Doctor'}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="text-right shrink-0">
                                                <div className="text-xs font-mono font-extrabold text-slate-800">
                                                    {timeDisplay}
                                                </div>
                                                <span className="inline-block mt-0.5 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-teal-50 text-teal-800 border border-teal-200">
                                                    WAITING
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {/* Pagination Footer when > 6 appointed tickets */}
                        {effectiveAppointed.length > QUEUE_PAGE_SIZE && (
                            <div className="px-4 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between text-xs text-slate-700 font-bold shrink-0">
                                <span>
                                    Showing {safeAppointedPage * QUEUE_PAGE_SIZE + 1}–{Math.min((safeAppointedPage + 1) * QUEUE_PAGE_SIZE, effectiveAppointed.length)} of {effectiveAppointed.length}
                                </span>
                                <div className="flex items-center gap-1.5">
                                    {Array.from({ length: totalAppointedPages }, (_, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => setAppointedPage(idx)}
                                            aria-label={`Appointed page ${idx + 1}`}
                                            className={`h-2 rounded-full transition-all cursor-pointer ${
                                                idx === safeAppointedPage ? 'w-5 bg-[#122a50]' : 'w-2 bg-slate-300'
                                            }`}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* COLUMN 2: WALK-IN */}
                    <div className="flex flex-col rounded-3xl bg-white border-2 border-slate-200 shadow-md overflow-hidden min-h-0">
                        {/* Column Header: Unified DENTRA Navy with Amber Indicator */}
                        <div className="bg-[#122a50] px-4 py-3.5 flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-2">
                                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" aria-hidden="true" />
                                <h3 className="text-base font-black tracking-wider text-white uppercase">
                                    WALK-IN
                                </h3>
                            </div>
                            <div className="flex items-center gap-2">
                                {totalWalkInPages > 1 && (
                                    <span className="text-[11px] font-bold text-white/80 bg-white/10 px-2 py-0.5 rounded-full">
                                        {safeWalkInPage + 1}/{totalWalkInPages}
                                    </span>
                                )}
                                <span className="text-xs font-black font-mono text-[#122a50] bg-amber-300 px-2.5 py-0.5 rounded-full shadow-2xs">
                                    {effectiveWalkIns.length}
                                </span>
                            </div>
                        </div>

                        {/* Fitted Rows List (Max 6 per page, no scrollbars, no ticket code) */}
                        <div className="flex-1 p-3 overflow-hidden flex flex-col justify-start gap-2.5 min-h-0 bg-slate-50/50">
                            {effectiveWalkIns.length === 0 ? (
                                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-500">
                                    <i className="bi bi-check2-circle text-3xl text-slate-400 mb-1.5" aria-hidden="true" />
                                    <span className="text-sm font-bold">No walk-in patients waiting</span>
                                </div>
                            ) : (
                                visibleWalkInTickets.map((ticket, index) => {
                                    const publicName = ticket.patient_public_name || ticket.patient_name || 'PATIENT';
                                    const arrivalTime = ticket.check_in_time || '—';
                                    const pos = ticket.position || safeWalkInPage * QUEUE_PAGE_SIZE + index + 1;

                                    return (
                                        <div
                                            key={ticket.id}
                                            className="p-3.5 rounded-2xl bg-white border border-slate-200/90 hover:border-slate-300 flex items-center justify-between gap-3 shadow-2xs shrink-0"
                                        >
                                            <span className="sr-only">{ticket.queue_code}</span>
                                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                                <div className="h-9 w-9 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 flex items-center justify-center font-mono text-sm font-black shrink-0 shadow-2xs">
                                                    #{pos}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-base sm:text-lg font-black text-[#0f172a] tracking-tight leading-tight">
                                                        {publicName}
                                                    </div>
                                                    <div className="text-xs font-bold text-slate-500 truncate mt-0.5">
                                                        {ticket.dentist_name || 'First Available Doctor'}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="text-right shrink-0">
                                                <div className="text-xs font-mono font-extrabold text-slate-800">
                                                    {arrivalTime}
                                                </div>
                                                <span className="inline-block mt-0.5 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-amber-50 text-amber-900 border border-amber-200">
                                                    WAITING
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {/* Pagination Footer when > 6 walk-in tickets */}
                        {effectiveWalkIns.length > QUEUE_PAGE_SIZE && (
                            <div className="px-4 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between text-xs text-slate-700 font-bold shrink-0">
                                <span>
                                    Showing {safeWalkInPage * QUEUE_PAGE_SIZE + 1}–{Math.min((safeWalkInPage + 1) * QUEUE_PAGE_SIZE, effectiveWalkIns.length)} of {effectiveWalkIns.length}
                                </span>
                                <div className="flex items-center gap-1.5">
                                    {Array.from({ length: totalWalkInPages }, (_, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => setWalkInPage(idx)}
                                            aria-label={`Walk-in page ${idx + 1}`}
                                            className={`h-2 rounded-full transition-all cursor-pointer ${
                                                idx === safeWalkInPage ? 'w-5 bg-[#122a50]' : 'w-2 bg-slate-300'
                                            }`}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </section>
            </main>

            {/* ═══════════════════════════════════════════════════════════
                3. BOTTOM METRICS STRIP & PRIVACY COMPLIANCE FOOTER (LIGHT MODE)
                ═══════════════════════════════════════════════════════════ */}
            <div className="bg-white border-t-2 border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs shrink-0">
                {/* Clinic Queue Summary Chips */}
                <div className="flex items-center gap-4 sm:gap-6">
                    <div className="flex items-center gap-2">
                        <span className="text-slate-600 font-bold">In Treatment:</span>
                        <span className="font-mono font-black text-emerald-700 text-sm">
                            {stats.serving_count ?? servingTickets.length}
                        </span>
                    </div>
                    <div className="h-3.5 w-px bg-slate-300" />
                    <div className="flex items-center gap-2">
                        <span className="text-slate-600 font-bold">Appointed Waiting:</span>
                        <span className="font-mono font-black text-teal-700 text-sm">
                            {effectiveAppointed.length}
                        </span>
                    </div>
                    <div className="h-3.5 w-px bg-slate-300" />
                    <div className="flex items-center gap-2">
                        <span className="text-slate-600 font-bold">Walk-Ins Waiting:</span>
                        <span className="font-mono font-black text-amber-700 text-sm">
                            {effectiveWalkIns.length}
                        </span>
                    </div>
                    <div className="h-3.5 w-px bg-slate-300" />
                    <div className="flex items-center gap-2">
                        <span className="text-slate-600 font-bold">Completed Today:</span>
                        <span className="font-mono font-black text-slate-900 text-sm">
                            {stats.completed_count ?? 0}
                        </span>
                    </div>
                </div>

                {/* Privacy & Live Status */}
                <div className="flex items-center gap-4 text-slate-600 font-bold text-[11px]">
                    <span className="hidden md:inline">
                        Patient Format: LAST NAME, F.
                    </span>
                    <div className="flex items-center gap-1.5">
                        <span
                            className={`h-2 w-2 rounded-full ${
                                isPollConnected ? 'bg-emerald-600' : 'bg-amber-600 animate-pulse'
                            }`}
                            aria-hidden="true"
                        />
                        <span className={isPollConnected ? 'text-slate-800' : 'text-amber-700'}>
                            {isSseActive ? 'SSE Real-Time Sync' : isPollConnected ? 'Active Sync' : 'Reconnecting...'}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
}
