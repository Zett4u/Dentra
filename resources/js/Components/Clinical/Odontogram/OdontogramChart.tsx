import { useState, useMemo } from 'react';
import axios from 'axios';

export interface ToothHistoryItem {
    id: number;
    condition: string;
    surface?: string;
    severity?: string;
    notes?: string;
    recorded_by?: string;
    recorded_at?: string;
    visit_id?: number;
}

export interface ToothData {
    tooth_number: number;
    quadrant: number;
    arch: 'upper' | 'lower';
    status: 'sound' | 'caries' | 'restored' | 'crown' | 'rct' | 'missing' | 'extraction_indicated' | 'implant';
    surfaces: string[];
    findings: string[];
    last_date: string | null;
    history: ToothHistoryItem[];
}

export interface OdontogramPayload {
    teeth: Record<string, ToothData>;
    recent_records?: any[];
    quadrants?: {
        upper_right: number[];
        upper_left: number[];
        lower_right: number[];
        lower_left: number[];
    };
}

export interface OdontogramChartProps {
    visitId: number;
    initialOdontogram?: OdontogramPayload;
    isLocked?: boolean;
    onAddRowForSelected?: (toothString: string) => void;
}

const CONDITION_COLORS: Record<string, { bg: string; text: string; border: string; label: string }> = {
    sound: { bg: 'bg-white', text: 'text-slate-700', border: 'border-slate-300', label: 'Healthy / Sound' },
    caries: { bg: 'bg-amber-100', text: 'text-amber-900', border: 'border-amber-400', label: 'Caries / Finding' },
    restored: { bg: 'bg-emerald-100', text: 'text-emerald-900', border: 'border-emerald-400', label: 'Restored' },
    crown: { bg: 'bg-blue-100', text: 'text-blue-900', border: 'border-blue-400', label: 'Crown' },
    rct: { bg: 'bg-rose-100', text: 'text-rose-900', border: 'border-rose-400', label: 'RCT' },
    missing: { bg: 'bg-slate-700', text: 'text-slate-100', border: 'border-slate-800', label: 'Extracted / Missing' },
    extraction_indicated: { bg: 'bg-orange-100', text: 'text-orange-900', border: 'border-orange-500 border-dashed', label: 'Ext. Indicated' },
    implant: { bg: 'bg-purple-100', text: 'text-purple-900', border: 'border-purple-400', label: 'Implant' },
};

const QUADRANTS = {
    upper_right: [18, 17, 16, 15, 14, 13, 12, 11],
    upper_left:  [21, 22, 23, 24, 25, 26, 27, 28],
    lower_right: [48, 47, 46, 45, 44, 43, 42, 41],
    lower_left:  [31, 32, 33, 34, 35, 36, 37, 38],
};

export const OdontogramChart: React.FC<OdontogramChartProps> = ({
    visitId,
    initialOdontogram,
    isLocked = false,
    onAddRowForSelected,
}) => {
    const [teethState, setTeethState] = useState<Record<string, ToothData>>(initialOdontogram?.teeth || {});
    const [selectedTeeth, setSelectedTeeth] = useState<Set<number>>(new Set());
    const [hoveredTooth, setHoveredTooth] = useState<ToothData | null>(null);

    // Modal state for marking tooth condition
    const [isConditionModalOpen, setIsConditionModalOpen] = useState(false);
    const [selectedCondition, setSelectedCondition] = useState<string>('caries');
    const [selectedSurfaces, setSelectedSurfaces] = useState<string[]>([]);
    const [conditionSeverity, setConditionSeverity] = useState<string>('moderate');
    const [conditionNotes, setConditionNotes] = useState<string>('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const sortedSelectedTeeth = useMemo(() => {
        return Array.from(selectedTeeth).sort((a, b) => a - b);
    }, [selectedTeeth]);

    const toggleToothSelection = (toothNumber: number) => {
        setSelectedTeeth(prev => {
            const next = new Set(prev);
            if (next.has(toothNumber)) {
                next.delete(toothNumber);
            } else {
                next.add(toothNumber);
            }
            return next;
        });
    };

    const clearSelection = () => {
        setSelectedTeeth(new Set());
    };

    const handleAddRowForSelected = () => {
        if (sortedSelectedTeeth.length === 0) return;
        const toothStr = sortedSelectedTeeth.join(', ');
        onAddRowForSelected?.(toothStr);
        clearSelection();
    };

    const toggleSurface = (surface: string) => {
        setSelectedSurfaces(prev => {
            if (prev.includes(surface)) {
                return prev.filter(s => s !== surface);
            } else {
                return [...prev, surface];
            }
        });
    };

    const handleSaveCondition = async () => {
        if (sortedSelectedTeeth.length === 0) return;
        setIsSubmitting(true);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/clinical/encounters/${visitId}/odontogram/conditions`, {
                tooth_numbers: sortedSelectedTeeth,
                condition: selectedCondition,
                surfaces: selectedSurfaces.length > 0 ? selectedSurfaces : 'whole',
                severity: conditionSeverity,
                notes: conditionNotes,
            });

            if (res.data && res.data.success) {
                setTeethState(res.data.odontogram.teeth);
                setIsConditionModalOpen(false);
                setSelectedSurfaces([]);
                setConditionNotes('');
                clearSelection();
            } else {
                setErrorMessage(res.data?.message || 'Failed to update tooth condition.');
            }
        } catch (err: any) {
            setErrorMessage(err.response?.data?.message || err.message || 'Network error updating tooth condition.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleClearToHealthy = async () => {
        if (sortedSelectedTeeth.length === 0) return;
        setIsSubmitting(true);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/clinical/encounters/${visitId}/odontogram/clear`, {
                tooth_numbers: sortedSelectedTeeth,
            });

            if (res.data && res.data.success) {
                setTeethState(res.data.odontogram.teeth);
                clearSelection();
            } else {
                setErrorMessage(res.data?.message || 'Failed to clear selected teeth.');
            }
        } catch (err: any) {
            setErrorMessage(err.response?.data?.message || err.message || 'Network error clearing teeth.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const renderToothBox = (num: number) => {
        const quad = Number(String(num)[0]);
        const arch: 'upper' | 'lower' = quad === 1 || quad === 2 ? 'upper' : 'lower';
        const data: ToothData = teethState[String(num)] || {
            tooth_number: num,
            quadrant: quad,
            arch: arch,
            status: 'sound',
            surfaces: [],
            findings: [],
            last_date: null,
            history: [],
        };

        const isSelected = selectedTeeth.has(num);
        const conditionConfig = CONDITION_COLORS[data.status] || CONDITION_COLORS.sound!;

        return (
            <div
                key={num}
                data-testid={`tooth-item-${num}`}
                onClick={() => toggleToothSelection(num)}
                onMouseEnter={() => setHoveredTooth(data)}
                onMouseLeave={() => setHoveredTooth(null)}
                className={`relative flex flex-col items-center justify-between w-9 h-13 sm:w-10 sm:h-14 p-1 rounded-md border text-center cursor-pointer select-none transition-all ${conditionConfig.bg} ${conditionConfig.border} ${
                    isSelected
                        ? 'ring-2 ring-blue-600 ring-offset-1 border-blue-600 scale-105 shadow-md z-10'
                        : 'hover:-translate-y-0.5 hover:shadow-xs'
                }`}
                title={`Tooth ${num}: ${conditionConfig.label}${data.findings.length > 0 ? ` (${data.findings.join('; ')})` : ''}`}
            >
                {/* Tooth number */}
                <span className={`text-[11px] font-bold ${data.status === 'missing' ? 'line-through text-slate-200' : conditionConfig.text}`}>
                    {num}
                </span>

                {/* Surface marker indicators if restored or caries */}
                {data.surfaces.length > 0 && data.status !== 'missing' ? (
                    <span className="text-[9px] font-mono font-bold tracking-tighter text-blue-800 bg-white/80 px-0.5 rounded leading-none">
                        {data.surfaces.join('')}
                    </span>
                ) : (
                    <span className="text-[8px] uppercase tracking-tighter opacity-60">
                        {data.status === 'sound' ? 'OK' : data.status.slice(0, 3)}
                    </span>
                )}

                {/* Condition mini-pill indicator */}
                <div className={`w-2 h-1 rounded-full ${isSelected ? 'bg-blue-600' : 'bg-slate-400/40'}`} />
            </div>
        );
    };

    return (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden" data-testid="odontogram-section">
            {/* Header Toolbar */}
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
                <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-blue-50 text-blue-600 rounded-lg">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                        </svg>
                    </span>
                    <div>
                        <h3 className="text-sm font-bold text-slate-900 leading-tight">
                            Interactive Odontogram
                        </h3>
                        <p className="text-[11px] text-slate-500">
                            FDI 32-Tooth Adult Chart · Surface &amp; Condition History
                        </p>
                    </div>
                </div>

                {/* Selection Controls (Manual pp. 68–79) */}
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200" data-testid="odontogram-selected-badge">
                        Selected: {sortedSelectedTeeth.length > 0 ? sortedSelectedTeeth.join(', ') : 'None'}
                    </span>

                    {/* Button: Add Row for Selected (Bridge to Treatment Ledger) */}
                    <button
                        type="button"
                        data-testid="odontogram-add-row-btn"
                        onClick={handleAddRowForSelected}
                        disabled={sortedSelectedTeeth.length === 0 || isLocked}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition-colors ${
                            sortedSelectedTeeth.length > 0 && !isLocked
                                ? 'bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800'
                                : 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                        }`}
                        title="Add row in Treatment Ledger prefilled with selected tooth numbers"
                    >
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        <span>Add Row for Selected</span>
                    </button>

                    {/* Button: Mark Condition */}
                    <button
                        type="button"
                        data-testid="odontogram-mark-condition-btn"
                        onClick={() => setIsConditionModalOpen(true)}
                        disabled={sortedSelectedTeeth.length === 0 || isLocked}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            sortedSelectedTeeth.length > 0 && !isLocked
                                ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                        }`}
                    >
                        Mark Condition
                    </button>

                    {/* Button: Reset to Healthy */}
                    <button
                        type="button"
                        onClick={handleClearToHealthy}
                        disabled={sortedSelectedTeeth.length === 0 || isLocked || isSubmitting}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            sortedSelectedTeeth.length > 0 && !isLocked
                                ? 'bg-white border-slate-300 text-emerald-700 hover:bg-emerald-50'
                                : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                        }`}
                        title="Reset selected teeth to Healthy / Sound"
                    >
                        Mark Sound
                    </button>

                    {/* Button: Clear Selection */}
                    <button
                        type="button"
                        onClick={clearSelection}
                        disabled={sortedSelectedTeeth.length === 0}
                        className="text-xs text-slate-500 hover:text-slate-800 disabled:text-slate-300 px-1 font-medium transition-colors"
                    >
                        Clear
                    </button>
                </div>
            </div>

            {/* Error Banner */}
            {errorMessage && (
                <div className="mx-4 mt-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between">
                    <span>{errorMessage}</span>
                    <button type="button" onClick={() => setErrorMessage(null)} className="text-rose-500 hover:text-rose-700 text-xs font-bold">✕</button>
                </div>
            )}

            {/* Status Color Legend (Legacy V1 Parity) */}
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
                {Object.entries(CONDITION_COLORS).map(([key, cfg]) => (
                    <div key={key} className="inline-flex items-center gap-1.5">
                        <span className={`w-2.5 h-2.5 rounded-xs border ${cfg.bg} ${cfg.border}`} />
                        <span>{cfg.label}</span>
                    </div>
                ))}
            </div>

            {/* Odontogram Grid: 2 Arches, 4 Quadrants */}
            <div className="p-4 sm:p-6 overflow-x-auto">
                <div className="min-w-[620px] max-w-4xl mx-auto space-y-6">
                    {/* 1. UPPER ARCH (Maxillary) */}
                    <div>
                        <div className="text-center mb-1.5">
                            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400 bg-slate-100 px-2.5 py-0.5 rounded-full">
                                Upper Arch (Maxillary)
                            </span>
                        </div>
                        <div className="flex items-center justify-center gap-4">
                            {/* Q1: Upper Right (18 to 11) */}
                            <div className="flex items-center gap-1 p-2 bg-slate-50/60 rounded-xl border border-slate-100">
                                <span className="text-[10px] font-bold text-slate-400 rotate-180 write-vertical mr-1" style={{ writingMode: 'vertical-rl' }}>
                                    Q1 (Right)
                                </span>
                                {QUADRANTS.upper_right.map(renderToothBox)}
                            </div>

                            {/* Midline Divider */}
                            <div className="h-14 w-px bg-slate-300" />

                            {/* Q2: Upper Left (21 to 28) */}
                            <div className="flex items-center gap-1 p-2 bg-slate-50/60 rounded-xl border border-slate-100">
                                {QUADRANTS.upper_left.map(renderToothBox)}
                                <span className="text-[10px] font-bold text-slate-400 write-vertical ml-1" style={{ writingMode: 'vertical-rl' }}>
                                    Q2 (Left)
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* 2. LOWER ARCH (Mandibular) */}
                    <div>
                        <div className="text-center mb-1.5">
                            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400 bg-slate-100 px-2.5 py-0.5 rounded-full">
                                Lower Arch (Mandibular)
                            </span>
                        </div>
                        <div className="flex items-center justify-center gap-4">
                            {/* Q4: Lower Right (48 to 41) */}
                            <div className="flex items-center gap-1 p-2 bg-slate-50/60 rounded-xl border border-slate-100">
                                <span className="text-[10px] font-bold text-slate-400 rotate-180 write-vertical mr-1" style={{ writingMode: 'vertical-rl' }}>
                                    Q4 (Right)
                                </span>
                                {QUADRANTS.lower_right.map(renderToothBox)}
                            </div>

                            {/* Midline Divider */}
                            <div className="h-14 w-px bg-slate-300" />

                            {/* Q3: Lower Left (31 to 38) */}
                            <div className="flex items-center gap-1 p-2 bg-slate-50/60 rounded-xl border border-slate-100">
                                {QUADRANTS.lower_left.map(renderToothBox)}
                                <span className="text-[10px] font-bold text-slate-400 write-vertical ml-1" style={{ writingMode: 'vertical-rl' }}>
                                    Q3 (Left)
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Hover Tooltip / Detail Strip */}
            <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-200 text-xs min-h-[48px] flex items-center justify-between">
                {hoveredTooth ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="font-bold text-slate-900">
                            Tooth #{hoveredTooth.tooth_number} ({hoveredTooth.arch === 'upper' ? 'Maxillary' : 'Mandibular'})
                        </span>
                        <span className="text-slate-600">
                            Condition: <strong className="capitalize">{hoveredTooth.status.replace('_', ' ')}</strong>
                        </span>
                        {hoveredTooth.surfaces.length > 0 && (
                            <span className="text-slate-600">
                                Surfaces: <strong className="font-mono">{hoveredTooth.surfaces.join(', ')}</strong>
                            </span>
                        )}
                        {hoveredTooth.findings.length > 0 && (
                            <span className="text-slate-600 truncate max-w-md">
                                Findings: <em>{hoveredTooth.findings.join('; ')}</em>
                            </span>
                        )}
                        {hoveredTooth.last_date && (
                            <span className="text-slate-400 text-[11px]">
                                Last recorded: {hoveredTooth.last_date}
                            </span>
                        )}
                    </div>
                ) : (
                    <span className="text-slate-400 text-[11px]">
                        Click any tooth to select · Hover to inspect past clinical findings &amp; surfaces · Click &quot;Add Row for Selected&quot; to transfer tooth numbers to Treatment Ledger
                    </span>
                )}
            </div>

            {/* Modal: Mark Condition & Surfaces */}
            {isConditionModalOpen && (
                <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">
                                    Record Tooth Condition
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Selected teeth: <strong className="text-blue-600 font-mono">#{sortedSelectedTeeth.join(', #')}</strong>
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsConditionModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
                            >
                                ✕
                            </button>
                        </div>

                        {/* Condition Radio Grid */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                                Clinical Condition
                            </label>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {Object.entries(CONDITION_COLORS).map(([key, cfg]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => setSelectedCondition(key)}
                                        className={`p-2.5 rounded-xl border text-left text-xs font-medium transition-all flex flex-col justify-between ${
                                            selectedCondition === key
                                                ? 'border-blue-600 ring-2 ring-blue-500 bg-blue-50/50'
                                                : 'border-slate-200 hover:border-slate-300 bg-white'
                                        }`}
                                    >
                                        <span className={`w-2.5 h-2.5 rounded-full ${cfg.bg} ${cfg.border} border mb-1`} />
                                        <span className="font-semibold text-slate-900 leading-tight">
                                            {cfg.label}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Surface Selection */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                                Affected Tooth Surfaces (Optional)
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {[
                                    { key: 'M', label: 'Mesial (M)' },
                                    { key: 'O', label: 'Occlusal/Incisal (O)' },
                                    { key: 'D', label: 'Distal (D)' },
                                    { key: 'B', label: 'Buccal/Facial (B)' },
                                    { key: 'L', label: 'Lingual (L)' },
                                ].map(s => {
                                    const active = selectedSurfaces.includes(s.key);
                                    return (
                                        <button
                                            key={s.key}
                                            type="button"
                                            onClick={() => toggleSurface(s.key)}
                                            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
                                                active
                                                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                            }`}
                                        >
                                            {s.label}
                                        </button>
                                    );
                                })}
                                {selectedSurfaces.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setSelectedSurfaces([])}
                                        className="text-xs text-slate-500 hover:text-slate-800 px-2"
                                    >
                                        Whole Tooth
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Severity & Notes */}
                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Severity
                                </label>
                                <select
                                    value={conditionSeverity}
                                    onChange={(e) => setConditionSeverity(e.target.value)}
                                    className="w-full text-xs rounded-lg border border-slate-300 p-2 focus:ring-2 focus:ring-blue-500"
                                >
                                    <option value="superficial">Superficial / Incipient</option>
                                    <option value="moderate">Moderate</option>
                                    <option value="severe">Severe / Deep</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Clinical Finding / Notes
                                </label>
                                <textarea
                                    value={conditionNotes}
                                    onChange={(e) => setConditionNotes(e.target.value)}
                                    rows={2}
                                    placeholder="Enter clinical observations, material, or recommendations..."
                                    className="w-full text-xs rounded-lg border border-slate-300 p-2 focus:ring-2 focus:ring-blue-500"
                                />
                            </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setIsConditionModalOpen(false)}
                                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveCondition}
                                disabled={isSubmitting}
                                className="px-5 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800 shadow-xs disabled:opacity-50"
                            >
                                {isSubmitting ? 'Saving...' : 'Save Condition'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
