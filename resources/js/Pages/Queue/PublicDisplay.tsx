import { useState, useEffect, useRef } from 'react';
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
    clinicName = 'Dominguez Dental Aesthetics',
    branchName = 'Main Clinic Branch',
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
    const prevServingCodesRef = useRef<string[]>(initialServing.map((t) => t.queue_code));

    // Live Digital Clock
    useEffect(() => {
        const updateClock = () => {
            const now = new Date();
            setCurrentTime(
                now.toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: true,
                })
            );
        };
        updateClock();
        const timer = setInterval(updateClock, 1000);
        return () => clearInterval(timer);
    }, []);

    // Web Audio Synthesized Chime (Two-tone Ding-Dong: D5 -> A5)
    const playChime = () => {
        if (!audioEnabled) return;
        try {
            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();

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
    };

    // Refresh state from API
    const refreshQueue = async () => {
        try {
            const stateUrl = window.location.pathname.startsWith('/display/')
                ? `${window.location.pathname}/state`
                : '/app/queue/public-display/state';

            const res = await axios.get(stateUrl);
            if (res.data && res.data.success) {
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
            }
        } catch {
            // Network fallback
        }
    };

    // SSE Stream Subscription + 5s Polling Fallback
    useEffect(() => {
        let eventSource: EventSource | null = null;
        try {
            eventSource = new EventSource('/app/calendar/stream');
            eventSource.onmessage = () => {
                refreshQueue();
            };
        } catch {
            // Fallback to polling
        }

        const pollTimer = setInterval(refreshQueue, 5000);

        return () => {
            if (eventSource) eventSource.close();
            clearInterval(pollTimer);
        };
    }, [audioEnabled]);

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
            <header className="border-b border-slate-800 bg-[#0b192e] px-6 py-4 flex flex-wrap items-center justify-between shadow-lg">
                <div className="flex items-center gap-4">
                    <div className="h-10 w-10 rounded-xl bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-blue-400 font-black text-lg shadow-inner">
                        D
                    </div>
                    <div>
                        <h1 className="text-xl md:text-2xl font-black tracking-tight text-white uppercase">
                            {clinicName}
                        </h1>
                        <p className="text-xs md:text-sm text-slate-400 font-semibold tracking-wide">
                            {branchName} &bull; <span className="text-blue-400">{todayDate}</span>
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-4 mt-3 sm:mt-0">
                    {/* Live Indicator */}
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold tracking-wider uppercase">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
                        <span>Live Queue</span>
                    </div>

                    {/* Clock Display */}
                    <div className="px-4 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700/80 font-mono text-base md:text-lg font-bold text-amber-400 tracking-wider shadow-inner">
                        {currentTime || '—'}
                    </div>

                    {/* Audio Chime Toggle */}
                    <button
                        type="button"
                        onClick={() => {
                            const next = !audioEnabled;
                            setAudioEnabled(next);
                            if (next) playChime();
                        }}
                        className={`p-2 rounded-xl text-xs font-bold transition-all border ${
                            audioEnabled
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30'
                                : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
                        }`}
                        title={audioEnabled ? 'Audio Chime Enabled' : 'Click to Enable Audio Chime'}
                    >
                        <i className={`bi ${audioEnabled ? 'bi-bell-fill' : 'bi-bell-slash'} mr-1.5`} />
                        {audioEnabled ? 'Sound On' : 'Muted'}
                    </button>

                    {/* Fullscreen Button */}
                    <button
                        type="button"
                        onClick={toggleFullscreen}
                        className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition-colors border border-slate-700"
                        title="Toggle Fullscreen"
                    >
                        <i className={`bi ${isFullscreen ? 'bi-fullscreen-exit' : 'bi-arrows-fullscreen'} mr-1.5`} />
                        {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    </button>
                </div>
            </header>

            {/* Main Stage Grid */}
            <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 overflow-hidden">
                {/* LEFT HERO: NOW SERVING (7 Columns) */}
                <section className="lg:col-span-7 flex flex-col gap-4">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                        <div className="flex items-center gap-2.5">
                            <span className="h-3.5 w-3.5 rounded-full bg-emerald-500 animate-pulse" />
                            <h2 className="text-xl md:text-2xl font-black tracking-wider text-emerald-400 uppercase">
                                Now Serving
                            </h2>
                        </div>
                        <span className="text-xs font-bold text-slate-400 bg-slate-800/80 px-3 py-1 rounded-full border border-slate-700">
                            {servingTickets.length} in Consultation
                        </span>
                    </div>

                    {servingTickets.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center p-12 rounded-3xl bg-[#0b192e]/60 border-2 border-dashed border-slate-800 text-center">
                            <div className="h-20 w-20 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-3xl text-blue-400 mb-4">
                                <i className="bi bi-heart-pulse" aria-hidden="true" />
                            </div>
                            <h3 className="text-xl font-bold text-slate-200 mb-1">
                                Operatories Preparing for Next Patient
                            </h3>
                            <p className="text-sm text-slate-400 max-w-sm">
                                Please observe the waiting queue. Your ticket number will be called and displayed here shortly.
                            </p>
                        </div>
                    ) : (
                        <div className="flex-1 flex flex-col gap-4 overflow-y-auto">
                            {servingTickets.map((ticket) => (
                                <div
                                    key={ticket.id}
                                    className="p-6 md:p-8 rounded-3xl bg-gradient-to-br from-[#0c2340] to-[#081729] border-2 border-emerald-500/50 shadow-2xl relative overflow-hidden flex flex-col justify-between"
                                >
                                    <div className="absolute -right-8 -top-8 w-40 h-40 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />

                                    <div className="flex items-center justify-between mb-4">
                                        <span className="px-3.5 py-1 rounded-full text-xs font-black tracking-widest bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 uppercase">
                                            {ticket.is_walk_in ? 'Walk-In Admitted' : 'Scheduled Appointment'}
                                        </span>
                                        {ticket.started_at && (
                                            <span className="text-xs font-mono text-slate-400">
                                                Called at {ticket.started_at}
                                            </span>
                                        )}
                                    </div>

                                    {/* Giant Ticket Code */}
                                    <div className="my-2 text-center">
                                        <div className="text-[12px] font-bold uppercase tracking-widest text-slate-400 mb-1">
                                            Ticket Number
                                        </div>
                                        <div className="text-7xl md:text-8xl font-black font-mono tracking-tight text-amber-300 drop-shadow-md">
                                            {ticket.queue_code}
                                        </div>
                                    </div>

                                    {/* Attending Station / Doctor */}
                                    <div className="mt-4 pt-4 border-t border-slate-700/60 flex items-center justify-between">
                                        <div>
                                            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                                                Proceed to Consultation Room
                                            </span>
                                            <span className="text-lg md:text-xl font-bold text-white">
                                                {ticket.dentist_name}
                                            </span>
                                        </div>
                                        <div className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black text-sm tracking-wider uppercase shadow-lg">
                                            Enter Now
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {/* RIGHT COLUMN: WAITING QUEUE (5 Columns) */}
                <section className="lg:col-span-5 flex flex-col gap-4">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                        <div className="flex items-center gap-2.5">
                            <span className="h-3.5 w-3.5 rounded-full bg-blue-500" />
                            <h2 className="text-xl md:text-2xl font-black tracking-wider text-blue-400 uppercase">
                                Next in Line
                            </h2>
                        </div>
                        <span className="text-xs font-bold text-blue-300 bg-blue-500/20 px-3 py-1 rounded-full border border-blue-500/30">
                            {waitingTickets.length} Waiting
                        </span>
                    </div>

                    {waitingTickets.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center p-8 rounded-3xl bg-[#0b192e]/40 border border-slate-800 text-center">
                            <i className="bi bi-check2-circle text-3xl text-slate-400 mb-2" aria-hidden="true" />
                            <h3 className="text-base font-bold text-slate-300">Queue is Clear</h3>
                            <p className="text-xs text-slate-500 mt-1">No additional patients currently waiting in line.</p>
                        </div>
                    ) : (
                        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                            {waitingTickets.map((ticket) => (
                                <div
                                    key={ticket.id}
                                    className="p-4 rounded-2xl bg-[#0b192e] border border-slate-700/70 hover:border-blue-500/50 transition-all flex items-center justify-between shadow-md"
                                >
                                    <div className="flex items-center gap-4">
                                        <div className="h-12 w-12 rounded-xl bg-slate-800 border border-slate-700 flex flex-col items-center justify-center text-slate-400 font-mono">
                                            <span className="text-[10px] uppercase font-bold leading-none">Pos</span>
                                            <span className="text-lg font-black text-white leading-none">#{ticket.position}</span>
                                        </div>
                                        <div>
                                            <div className="text-2xl font-black font-mono tracking-tight text-white">
                                                {ticket.queue_code}
                                            </div>
                                            <div className="text-xs text-slate-400 font-medium">
                                                {ticket.dentist_name}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="text-right">
                                        <span className="inline-block px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-800 text-slate-300 border border-slate-700 mb-1">
                                            {ticket.is_walk_in ? 'Walk-in' : 'Scheduled'}
                                        </span>
                                        {ticket.check_in_time && (
                                            <div className="text-[11px] text-slate-500 font-mono">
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
                            <span className="text-slate-400 block font-medium">In Treatment</span>
                            <span className="text-base font-bold text-emerald-400 font-mono">{stats.serving_count}</span>
                        </div>
                        <div className="h-6 w-px bg-slate-800" />
                        <div>
                            <span className="text-slate-400 block font-medium">In Waiting Line</span>
                            <span className="text-base font-bold text-amber-400 font-mono">{stats.waiting_count}</span>
                        </div>
                        <div className="h-6 w-px bg-slate-800" />
                        <div>
                            <span className="text-slate-400 block font-medium">Completed Today</span>
                            <span className="text-base font-bold text-blue-400 font-mono">{stats.completed_count}</span>
                        </div>
                    </div>
                </section>
            </main>

            {/* Privacy Compliance Footer */}
            <footer className="border-t border-slate-800/80 bg-[#071120] px-6 py-2.5 flex items-center justify-between text-[11px] text-slate-500">
                <div>
                    &copy; {new Date().getFullYear()} {clinicName}. All rights reserved. &bull; Strict Patient Privacy & Zero PHI Broadcast.
                </div>
                <div className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span>Real-Time Stream Active</span>
                </div>
            </footer>
        </div>
    );
}
