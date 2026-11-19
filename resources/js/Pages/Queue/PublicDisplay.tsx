import { useState, useEffect, useRef, useCallback } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';

interface ServingTicket {
    id: number;
    queue_code: string;
    queue_number: number;
    status: 'current';
    dentist_name: string;
    is_walk_in: boolean;
    started_at: string | null;
}

interface WaitingTicket {
    id: number;
    queue_code: string;
    queue_number: number;
    position: number;
    status: 'waiting';
    dentist_name: string;
    is_walk_in: boolean;
    check_in_time: string | null;
}

interface PublicDisplayProps {
    clinicName: string;
    branchName: string;
    branchTimezone: string;
    todayDate: string;
    servingTickets: ServingTicket[];
    waitingTickets: WaitingTicket[];
    stats: {
        serving_count: number;
        waiting_count: number;
        completed_count: number;
    };
}

export default function PublicDisplay({
    clinicName = 'Dental Clinic',
    branchName = 'Main Clinic Branch',
    branchTimezone = 'Asia/Manila',
    todayDate = '',
    servingTickets: initialServing = [],
    waitingTickets: initialWaiting = [],
    stats: initialStats = { serving_count: 0, waiting_count: 0, completed_count: 0 },
}: PublicDisplayProps) {
    const [servingTickets, setServingTickets] = useState<ServingTicket[]>(initialServing);
    const [waitingTickets, setWaitingTickets] = useState<WaitingTicket[]>(initialWaiting);
    const [stats, setStats] = useState(initialStats);
    const [currentTime, setCurrentTime] = useState<string>('');
    const [audioEnabled, setAudioEnabled] = useState<boolean>(false);
    const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
    const [isPollConnected, setIsPollConnected] = useState<boolean>(true);
    const prevServingCodesRef = useRef<string[]>(initialServing.map((t) => t.queue_code));
    const audioEnabledRef = useRef<boolean>(false);
    const audioCtxRef = useRef<AudioContext | null>(null);

    // Close singleton AudioContext cleanly on unmount (prevents 24/7 TV kiosk resource leaks)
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

    // Sync fullscreen state when user exits via Escape key or browser chrome
    useEffect(() => {
        const handleFullscreenChange = () => {
            setIsFullscreen(Boolean(document.fullscreenElement));
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
        };
    }, []);

    // Web Audio Synthesized Chime (Two-tone Ding-Dong: D5 -> A5) reusing a single AudioContext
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
                gain.gain.exponentialRampToValueAtTime(0.3, startTime + 0.05);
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
            // AudioContext not allowed or not supported
        }
    }, []);

    // Refresh state from Zero-PHI public poll endpoint
    const refreshQueue = useCallback(async () => {
        try {
            const stateUrl = window.location.pathname.startsWith('/display/')
                ? `${window.location.pathname}/state`
                : '/app/queue/public-display/state';

            const res = await axios.get(stateUrl);
            if (res.data && (res.data.success || Array.isArray(res.data.servingTickets))) {
                const newServing: ServingTicket[] = res.data.servingTickets || [];
                const newWaiting: WaitingTicket[] = res.data.waitingTickets || [];

                // Check if any new ticket code arrived in serving
                const newCodes = newServing.map((t) => t.queue_code);
                const hasNewServing = newCodes.some((code) => !prevServingCodesRef.current.includes(code));
                if (hasNewServing) {
                    playChime();
                }
                prevServingCodesRef.current = newCodes;

                setServingTickets(newServing);
                setWaitingTickets(newWaiting);
                if (res.data.stats) {
                    setStats(res.data.stats);
                }
                setIsPollConnected(true);
            }
        } catch {
            setIsPollConnected(false);
        }
    }, [playChime]);

    // Zero-PHI Public Poll Loop (no unauthenticated /app/calendar/stream EventSource)
    useEffect(() => {
        const pollTimer = setInterval(() => {
            void refreshQueue();
        }, 5000);

        return () => {
            clearInterval(pollTimer);
        };
    }, [refreshQueue]);

    const toggleFullscreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
        } else {
            document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
        }
    };

    return (
        <div className="min-h-screen bg-[#071120] text-slate-100 flex flex-col font-sans select-none antialiased">
            <Head title={`Live Waiting Screen — ${clinicName}`} />

            {/* Top Navigation Header */}
            <header className="border-b border-slate-800 bg-[#0b192e] px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-lg">
                <div className="flex items-center gap-4">
                    <div
                        className="h-10 w-10 rounded-xl bg-[#0d9488]/20 border border-[#0d9488]/50 flex items-center justify-center text-teal-300 font-black text-lg shadow-inner"
                        aria-hidden="true"
                    >
                        D
                    </div>
                    <div>
                        <h1 className="text-xl md:text-2xl font-black tracking-tight text-white uppercase">
                            {clinicName}
                        </h1>
                        <p className="text-xs md:text-sm text-slate-300 font-semibold tracking-wide">
                            {branchName} &bull; <span className="text-teal-300">{todayDate}</span>
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {/* Live Indicator */}
                    <div
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-bold tracking-wider uppercase ${
                            isPollConnected
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        }`}
                    >
                        <span
                            className={`h-2 w-2 rounded-full ${
                                isPollConnected ? 'bg-emerald-400 animate-ping' : 'bg-amber-400 animate-pulse'
                            }`}
                            aria-hidden="true"
                        />
                        <span>Live Queue</span>
                    </div>

                    {/* Clock Display */}
                    <div className="px-4 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700/80 font-mono tabular-nums text-base md:text-lg font-bold text-amber-300 tracking-wider shadow-inner">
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
                        className={`p-2 rounded-xl text-xs font-bold transition-all border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                            audioEnabled
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30'
                                : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                        }`}
                        title={audioEnabled ? 'Audio Chime Enabled' : 'Click to Enable Audio Chime'}
                    >
                        <i className={`bi ${audioEnabled ? 'bi-bell-fill' : 'bi-bell-slash'} mr-1.5`} aria-hidden="true" />
                        {audioEnabled ? 'Sound On' : 'Muted'}
                    </button>

                    {/* Fullscreen Button */}
                    <button
                        type="button"
                        onClick={toggleFullscreen}
                        aria-pressed={isFullscreen}
                        className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors border border-slate-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                        title="Toggle Fullscreen"
                    >
                        <i
                            className={`bi ${isFullscreen ? 'bi-fullscreen-exit' : 'bi-arrows-fullscreen'} mr-1.5`}
                            aria-hidden="true"
                        />
                        {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    </button>
                </div>
            </header>

            {/* Main Stage Grid (scrollable on tablet/mobile, locked full-height stage on lg TV screens) */}
            <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 overflow-y-auto lg:overflow-hidden">
                {/* LEFT HERO: NOW SERVING (7 Columns) */}
                <section className="lg:col-span-7 flex flex-col gap-4 min-h-0">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                        <div className="flex items-center gap-2.5">
                            <span className="h-3.5 w-3.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                            <h2 className="text-xl md:text-2xl font-black tracking-wider text-emerald-400 uppercase">
                                Now Serving
                            </h2>
                        </div>
                        <span className="text-xs font-bold text-slate-300 bg-slate-800/80 px-3 py-1 rounded-full border border-slate-700">
                            {servingTickets.length} in Consultation
                        </span>
                    </div>

                    {servingTickets.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center p-12 rounded-3xl bg-[#0b192e]/60 border-2 border-dashed border-slate-800 text-center">
                            <div className="h-20 w-20 rounded-2xl bg-[#0d9488]/15 border border-[#0d9488]/30 flex items-center justify-center text-3xl text-teal-300 mb-4">
                                <i className="bi bi-heart-pulse" aria-hidden="true" />
                            </div>
                            <h3 className="text-xl font-bold text-slate-100 mb-1">
                                Operatories Preparing for Next Patient
                            </h3>
                            <p className="text-sm text-slate-400 max-w-sm">
                                Please observe the waiting queue. Your ticket number will be called and displayed here
                                shortly.
                            </p>
                        </div>
                    ) : (
                        <div className="flex-1 flex flex-col gap-4 overflow-y-auto">
                            {servingTickets.map((ticket) => (
                                <div
                                    key={ticket.id}
                                    className="p-6 md:p-8 rounded-3xl bg-gradient-to-br from-[#0c2340] to-[#081729] border-2 border-emerald-500/50 shadow-2xl relative overflow-hidden flex flex-col justify-between"
                                >
                                    <div
                                        className="absolute -right-8 -top-8 w-40 h-40 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none"
                                        aria-hidden="true"
                                    />

                                    <div className="flex items-center justify-between mb-4">
                                        <span className="px-3.5 py-1 rounded-full text-xs font-black tracking-widest bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 uppercase">
                                            {ticket.is_walk_in ? 'Walk-In Admitted' : 'Scheduled Appointment'}
                                        </span>
                                        {ticket.started_at && (
                                            <span className="text-xs font-mono text-slate-300">
                                                Called at {ticket.started_at}
                                            </span>
                                        )}
                                    </div>

                                    {/* Giant Ticket Code */}
                                    <div className="my-2 text-center">
                                        <div className="text-[12px] font-bold uppercase tracking-widest text-slate-300 mb-1">
                                            Ticket Number
                                        </div>
                                        <div className="text-7xl md:text-8xl font-black font-mono tabular-nums tracking-tight text-amber-300 drop-shadow-md">
                                            {ticket.queue_code}
                                        </div>
                                    </div>

                                    {/* Attending Station / Doctor */}
                                    <div className="mt-4 pt-4 border-t border-slate-700/60 flex items-center justify-between gap-4">
                                        <div>
                                            <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider block">
                                                Proceed to Consultation Room
                                            </span>
                                            <span className="text-lg md:text-xl font-bold text-white">
                                                {ticket.dentist_name}
                                            </span>
                                        </div>
                                        <div className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black text-sm tracking-wider uppercase shadow-lg shrink-0">
                                            Enter Now
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {/* RIGHT COLUMN: WAITING QUEUE (5 Columns) */}
                <section className="lg:col-span-5 flex flex-col gap-4 min-h-0">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                        <div className="flex items-center gap-2.5">
                            <span className="h-3.5 w-3.5 rounded-full bg-teal-400" aria-hidden="true" />
                            <h2 className="text-xl md:text-2xl font-black tracking-wider text-teal-300 uppercase">
                                Next in Line
                            </h2>
                        </div>
                        <span className="text-xs font-bold text-teal-200 bg-[#0d9488]/20 px-3 py-1 rounded-full border border-[#0d9488]/40">
                            {waitingTickets.length} Waiting
                        </span>
                    </div>

                    {waitingTickets.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center p-8 rounded-3xl bg-[#0b192e]/40 border border-slate-800 text-center">
                            <i className="bi bi-check2-circle text-3xl text-slate-300 mb-2" aria-hidden="true" />
                            <h3 className="text-base font-bold text-slate-200">Queue is Clear</h3>
                            <p className="text-xs text-slate-400 mt-1">
                                No additional patients currently waiting in line.
                            </p>
                        </div>
                    ) : (
                        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                            {waitingTickets.map((ticket) => (
                                <div
                                    key={ticket.id}
                                    className="p-4 rounded-2xl bg-[#0b192e] border border-slate-700/70 hover:border-teal-500/50 transition-all flex items-center justify-between shadow-md"
                                >
                                    <div className="flex items-center gap-4">
                                        <div className="h-12 w-12 rounded-xl bg-slate-800 border border-slate-700 flex flex-col items-center justify-center text-slate-300 font-mono">
                                            <span className="text-[10px] uppercase font-bold leading-none">Pos</span>
                                            <span className="text-lg font-black text-white leading-none">
                                                #{ticket.position}
                                            </span>
                                        </div>
                                        <div>
                                            <div className="text-2xl font-black font-mono tabular-nums tracking-tight text-white">
                                                {ticket.queue_code}
                                            </div>
                                            <div className="text-xs text-slate-300 font-medium">
                                                {ticket.dentist_name}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="text-right">
                                        <span className="inline-block px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-800 text-slate-200 border border-slate-700 mb-1">
                                            {ticket.is_walk_in ? 'Walk-in' : 'Scheduled'}
                                        </span>
                                        {ticket.check_in_time && (
                                            <div className="text-[11px] text-slate-400 font-mono">
                                                Arrived {ticket.check_in_time}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Bottom Stats Summary Card */}
                    <div className="p-4 rounded-2xl bg-[#0b192e]/80 border border-slate-800 flex items-center justify-around text-center text-xs">
                        <div>
                            <span className="text-slate-300 block font-medium">In Treatment</span>
                            <span className="text-base font-bold text-emerald-400 font-mono tabular-nums">
                                {stats.serving_count}
                            </span>
                        </div>
                        <div className="h-6 w-px bg-slate-800" />
                        <div>
                            <span className="text-slate-300 block font-medium">In Waiting Line</span>
                            <span className="text-base font-bold text-amber-300 font-mono tabular-nums">
                                {stats.waiting_count}
                            </span>
                        </div>
                        <div className="h-6 w-px bg-slate-800" />
                        <div>
                            <span className="text-slate-300 block font-medium">Completed Today</span>
                            <span className="text-base font-bold text-teal-300 font-mono tabular-nums">
                                {stats.completed_count}
                            </span>
                        </div>
                    </div>
                </section>
            </main>

            {/* Privacy Compliance Footer */}
            <footer className="border-t border-slate-800/80 bg-[#071120] px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <div>
                    &copy; {new Date().getFullYear()} {clinicName}. All rights reserved. &bull; Strict Patient Privacy
                    &amp; Zero PHI Broadcast.
                </div>
                <div role="status" aria-live="polite" className="flex items-center gap-2 font-medium">
                    <span
                        className={`h-2 w-2 rounded-full ${
                            isPollConnected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                        }`}
                        aria-hidden="true"
                    />
                    <span className={isPollConnected ? 'text-slate-300' : 'text-amber-300'}>
                        {isPollConnected ? 'Live Polling Active' : 'Connection Interrupted — Retrying'}
                    </span>
                </div>
            </footer>
        </div>
    );
}
