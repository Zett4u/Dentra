/**
 * Hoisted singleton Philippine Peso currency formatter (`en-PH`).
 * Standardizes clinical & financial amounts across DENTRA V2.
 */

const defaultFormatter = new Intl.NumberFormat('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const formatterCache = new Map<number, Intl.NumberFormat>([[2, defaultFormatter]]);

function getNumberFormatter(decimals: number): Intl.NumberFormat {
    const normalized = Number.isInteger(decimals) && decimals >= 0 && decimals <= 6 ? decimals : 2;
    const cached = formatterCache.get(normalized);
    if (cached) {
        return cached;
    }

    const created = new Intl.NumberFormat('en-PH', {
        minimumFractionDigits: normalized,
        maximumFractionDigits: normalized,
    });
    formatterCache.set(normalized, created);
    return created;
}

export function formatPeso(
    amount: number | string | null | undefined,
    options?: { prefix?: '₱' | 'PHP'; decimals?: number }
): string {
    const numeric =
        typeof amount === 'number'
            ? amount
            : typeof amount === 'string' && amount.trim() !== ''
              ? Number(amount)
              : 0;
    const safe = Number.isFinite(numeric) ? numeric : 0;
    const prefix = options?.prefix ?? '₱';
    const decimals = options?.decimals ?? 2;

    const isNegative = safe < 0;
    const formatted = getNumberFormatter(decimals).format(Math.abs(safe));

    if (prefix === 'PHP') {
        return isNegative ? `-PHP ${formatted}` : `PHP ${formatted}`;
    }

    return isNegative ? `-₱${formatted}` : `₱${formatted}`;
}
