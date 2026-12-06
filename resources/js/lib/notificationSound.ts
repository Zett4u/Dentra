import type { NotificationPreferences } from '@/types/inertia';

let sharedAudioCtx: AudioContext | null = null;
let listenersBound = false;

function getAudioContextClass(): typeof AudioContext | null {
    if (typeof window === 'undefined') {
        return null;
    }

    const w = window as Window & { webkitAudioContext?: typeof AudioContext };

    return window.AudioContext || w.webkitAudioContext || null;
}

export function bindNotificationAudioUnlock(): void {
    if (typeof window === 'undefined' || listenersBound) {
        return;
    }

    listenersBound = true;

    const unlock = () => {
        try {
            const Ctx = getAudioContextClass();
            if (!Ctx) return;
            if (!sharedAudioCtx) {
                sharedAudioCtx = new Ctx();
            }
            if (sharedAudioCtx.state === 'suspended') {
                void sharedAudioCtx.resume().catch(() => {});
            }
        } catch {
            // Respect autoplay/sandbox failures silently without disrupting UI
        }
    };

    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
}

export function isWithinQuietHours(prefs?: NotificationPreferences | null, nowDate: Date = new Date()): boolean {
    if (!prefs?.quiet_hours_enabled || !prefs.quiet_hours_start || !prefs.quiet_hours_end) {
        return false;
    }

    try {
        const tz = prefs.timezone || 'Asia/Manila';
        const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: tz,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        }).formatToParts(nowDate);

        const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
        const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
        const currentMinutes = Number(hh) * 60 + Number(mm);

        const [sh = 0, sm = 0] = prefs.quiet_hours_start.split(':').map(Number);
        const [eh = 0, em = 0] = prefs.quiet_hours_end.split(':').map(Number);
        if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) {
            return false;
        }

        const startMin = sh * 60 + sm;
        const endMin = eh * 60 + em;

        if (startMin === endMin) {
            return false;
        }

        if (startMin < endMin) {
            return currentMinutes >= startMin && currentMinutes < endMin;
        }

        // Overnight window (e.g. 22:00 -> 07:00)
        return currentMinutes >= startMin || currentMinutes < endMin;
    } catch {
        return false;
    }
}

export function shouldPlayNotificationSound(
    priority: string = 'normal',
    prefs?: NotificationPreferences | null,
    isCatchUp: boolean = false
): boolean {
    if (isCatchUp) {
        return false;
    }

    const mode = prefs?.sound_mode ?? 'all';
    if (mode === 'muted') {
        return false;
    }

    if (mode === 'important_only' && priority !== 'urgent' && priority !== 'high') {
        return false;
    }

    if (isWithinQuietHours(prefs)) {
        return false;
    }

    return true;
}

export function playNotificationChime(
    priority: string = 'normal',
    prefs?: NotificationPreferences | null,
    isCatchUp: boolean = false
): boolean {
    if (!shouldPlayNotificationSound(priority, prefs, isCatchUp)) {
        return false;
    }

    try {
        const Ctx = getAudioContextClass();
        if (!Ctx) return false;
        if (!sharedAudioCtx) {
            sharedAudioCtx = new Ctx();
        }
        const scheduleTones = (ctx: AudioContext) => {
            const now = ctx.currentTime;
            const tones = priority === 'urgent' ? [783.99, 1046.5] : [587.33, 880.0];
            tones.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, now + idx * 0.11);

                gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
                gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.11 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.22);

                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + idx * 0.11);
                osc.stop(now + idx * 0.11 + 0.24);
            });
        };

        if (sharedAudioCtx.state === 'suspended') {
            void sharedAudioCtx.resume().then(() => {
                if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
                    scheduleTones(sharedAudioCtx);
                }
            }).catch(() => {});
            return false;
        }
        if (sharedAudioCtx.state !== 'running') {
            return false;
        }

        scheduleTones(sharedAudioCtx);

        return true;
    } catch {
        // Never surface NotAllowedError or audio unavailability as a UI failure
        return false;
    }
}
