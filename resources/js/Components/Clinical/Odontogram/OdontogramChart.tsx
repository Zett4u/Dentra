import { useState, useMemo, useEffect } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';

export interface ToothHistoryItem {
    id: number;
    condition: string;
    treatment_status?: 'existing' | 'proposed' | 'in_progress' | 'completed';
    procedure_name?: string;
    surface?: string;
    severity?: string;
    notes?: string;
    recorded_by?: string;
    recorded_at?: string;
    visit_id?: number;
}

export interface ToothData {
    tooth_number: number;
    dentition_type?: 'permanent' | 'primary';
    quadrant: number;
    arch: 'upper' | 'lower';
    status: 'sound' | 'caries' | 'restored' | 'crown' | 'rct' | 'missing' | 'extraction_indicated' | 'implant';
    treatment_status?: 'existing' | 'proposed' | 'in_progress' | 'completed';
    surfaces: string[];
    surface_conditions?: Record<string, string>;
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
        primary_upper_right?: number[];
        primary_upper_left?: number[];
        primary_lower_right?: number[];
        primary_lower_left?: number[];
    };
}

export interface OdontogramChartProps {
    visitId: number;
    initialOdontogram?: OdontogramPayload;
    isLocked?: boolean;
    onAddRowForSelected?: (toothString: string, procedureName?: string, baseFee?: number) => void;
    onLedgerSynced?: () => void;
}

const CONDITION_COLORS: Record<string, { bg: string; text: string; border: string; svgFill: string; label: string }> = {
    sound: { bg: 'bg-white', text: 'text-slate-700', border: 'border-slate-300', svgFill: '#ffffff', label: 'Healthy / Sound' },
    caries: { bg: 'bg-amber-100', text: 'text-amber-900', border: 'border-amber-400', svgFill: '#fbbf24', label: 'Caries / Decay' },
    restored: { bg: 'bg-emerald-100', text: 'text-emerald-900', border: 'border-emerald-400', svgFill: '#34d399', label: 'Restored / Filling' },
    crown: { bg: 'bg-blue-100', text: 'text-blue-900', border: 'border-blue-400', svgFill: '#60a5fa', label: 'Crown / Jacket' },
    rct: { bg: 'bg-rose-100', text: 'text-rose-900', border: 'border-rose-400', svgFill: '#fb7185', label: 'Root Canal (RCT)' },
    missing: { bg: 'bg-slate-700', text: 'text-slate-100', border: 'border-slate-800', svgFill: '#334155', label: 'Extracted / Missing' },
    extraction_indicated: { bg: 'bg-orange-100', text: 'text-orange-900', border: 'border-orange-500 border-dashed', svgFill: '#fb923c', label: 'Ext. Indicated' },
    implant: { bg: 'bg-purple-100', text: 'text-purple-900', border: 'border-purple-400', svgFill: '#c084fc', label: 'Dental Implant' },
};

const PERMANENT_QUADRANTS = {
    upper_right: [18, 17, 16, 15, 14, 13, 12, 11],
    upper_left:  [21, 22, 23, 24, 25, 26, 27, 28],
    lower_right: [48, 47, 46, 45, 44, 43, 42, 41],
    lower_left:  [31, 32, 33, 34, 35, 36, 37, 38],
};

const PRIMARY_QUADRANTS = {
    upper_right: [55, 54, 53, 52, 51],
    upper_left:  [61, 62, 63, 64, 65],
    lower_right: [85, 84, 83, 82, 81],
    lower_left:  [71, 72, 73, 74, 75],
};

export const OdontogramChart: React.FC<OdontogramChartProps> = ({
    visitId,
    initialOdontogram,
    isLocked = false,
    onAddRowForSelected,
    onLedgerSynced,
}) => {
    const [teethState, setTeethState] = useState<Record<string, ToothData>>(initialOdontogram?.teeth || {});
    const [dentitionMode, setDentitionMode] = useState<'permanent' | 'primary' | 'mixed'>('permanent');
    const [selectedTeeth, setSelectedTeeth] = useState<Set<number>>(new Set());
    const [hoveredTooth, setHoveredTooth] = useState<ToothData | null>(null);
    const [inspectTooth, setInspectTooth] = useState<ToothData | null>(null);

    // Modal state for marking tooth condition & surfaces
    const [isConditionModalOpen, setIsConditionModalOpen] = useState(false);
    const [selectedCondition, setSelectedCondition] = useState<string>('caries');
    const [treatmentStatus, setTreatmentStatus] = useState<'existing' | 'proposed' | 'in_progress' | 'completed'>('existing');
    const [procedureName, setProcedureName] = useState<string>('');
    const [procedureFee, setProcedureFee] = useState<string>('0');
    const [syncToLedger, setSyncToLedger] = useState<boolean>(false);
    const [selectedSurfaces, setSelectedSurfaces] = useState<string[]>([]);
    const [conditionSeverity, setConditionSeverity] = useState<string>('moderate');
    const [conditionNotes, setConditionNotes] = useState<string>('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!isConditionModalOpen && !inspectTooth) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (inspectTooth) {
                setInspectTooth(null);
                return;
            }
            if (isConditionModalOpen && !isSubmitting) {
                setIsConditionModalOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isConditionModalOpen, inspectTooth, isSubmitting]);

    const sortedSelectedTeeth = useMemo(() => {
        return Array.from(selectedTeeth).sort((a, b) => a - b);
    }, [selectedTeeth]);

    const toggleToothSelection = (toothNumber: number, preselectedSurface?: string) => {
        setSelectedTeeth(prev => {
            const next = new Set(prev);
            if (next.has(toothNumber) && !preselectedSurface) {
                next.delete(toothNumber);
            } else {
                next.add(toothNumber);
            }
            return next;
        });

        if (preselectedSurface) {
            setSelectedSurfaces(prev =>
                prev.includes(preselectedSurface) ? prev : [...prev, preselectedSurface]
            );
        }
    };

    const clearSelection = () => {
        setSelectedTeeth(new Set());
        setSelectedSurfaces([]);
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
                treatment_status: treatmentStatus,
                procedure_name: procedureName || undefined,
                fee: Number(procedureFee) || 0,
                sync_to_ledger: syncToLedger,
                surfaces: selectedSurfaces.length > 0 ? selectedSurfaces : 'whole',
                severity: conditionSeverity,
                notes: conditionNotes,
            });

            if (res.data && res.data.success) {
                setTeethState(res.data.odontogram.teeth);
                if (syncToLedger) {
                    const toothStr = sortedSelectedTeeth.join(', ');
                    const label = procedureName || `${CONDITION_COLORS[selectedCondition]?.label || selectedCondition}${selectedSurfaces.length > 0 ? ` (${selectedSurfaces.join('')})` : ''}`;
                    onAddRowForSelected?.(toothStr, label, Number(procedureFee) || 0);
                    onLedgerSynced?.();
                }
                setIsConditionModalOpen(false);
                setSelectedSurfaces([]);
                setConditionNotes('');
                setProcedureName('');
                setProcedureFee('0');
                clearSelection();
            } else {
                setErrorMessage(res.data?.message || 'Failed to update tooth condition.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Network error updating tooth condition.'));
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
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Network error clearing teeth.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const getSurfaceFill = (data: ToothData, surfaceCode: string): string => {
        if (data.status === 'missing') return '#334155';
        const surfCond = data.surface_conditions?.[surfaceCode];
        const surfCondCfg = surfCond ? CONDITION_COLORS[surfCond] : undefined;
        if (surfCond && surfCond !== 'sound' && surfCondCfg) {
            return surfCondCfg.svgFill;
        }
        const statusCfg = CONDITION_COLORS[data.status];
        if (data.surfaces.includes(surfaceCode) && statusCfg) {
            return statusCfg.svgFill;
        }
        if (data.surfaces.length === 0 && data.status !== 'sound' && statusCfg) {
            return statusCfg.svgFill;
        }
        return '#ffffff';
    };

    const renderToothBox = (num: number) => {
        const quad = Number(String(num)[0]);
        const arch: 'upper' | 'lower' = (quad === 1 || quad === 2 || quad === 5 || quad === 6) ? 'upper' : 'lower';
        const data: ToothData = teethState[String(num)] || {
            tooth_number: num,
            dentition_type: quad >= 5 ? 'primary' : 'permanent',
            quadrant: quad,
            arch: arch,
            status: 'sound',
            treatment_status: 'existing',
            surfaces: [],
            surface_conditions: { M: 'sound', O: 'sound', D: 'sound', B: 'sound', L: 'sound' },
            findings: [],
            last_date: null,
            history: [],
        };

        const isSelected = selectedTeeth.has(num);
        const conditionConfig = CONDITION_COLORS[data.status] || CONDITION_COLORS.sound!;
        const isRightSide = quad === 1 || quad === 4 || quad === 5 || quad === 8;
        // On patient's right side (left side of screen), Distal is left, Mesial is right (towards midline)
        const leftSurface = isRightSide ? 'D' : 'M';
        const rightSurface = isRightSide ? 'M' : 'D';
        const topSurface = arch === 'upper' ? 'B' : 'L';
        const bottomSurface = arch === 'upper' ? 'L' : 'B';

        return (
            <button
                key={num}
                type="button"
                data-testid={`tooth-item-${num}`}
                aria-pressed={isSelected}
                aria-label={`Tooth ${num}: ${conditionConfig.label}${data.surfaces.length > 0 ? `, surfaces ${data.surfaces.join(' ')}` : ''}${data.findings.length > 0 ? ` (${data.findings.join('; ')})` : ''}`}
                onClick={() => toggleToothSelection(num)}
                onDoubleClick={() => setInspectTooth(data)}
                onMouseEnter={() => setHoveredTooth(data)}
                onMouseLeave={() => setHoveredTooth(null)}
                onFocus={() => setHoveredTooth(data)}
                onBlur={() => setHoveredTooth(null)}
                className={`relative flex flex-col items-center justify-between w-11 h-16 sm:w-12 sm:h-18 p-1 rounded-lg border text-center cursor-pointer select-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-1 ${conditionConfig.bg} ${conditionConfig.border} ${
                    isSelected
                        ? 'ring-2 ring-[#0d9488] ring-offset-1 border-[#0d9488] scale-105 shadow-md z-10'
                        : 'hover:-translate-y-0.5 hover:shadow-xs'
                }`}
                title={`Tooth ${num}: ${conditionConfig.label}${data.findings.length > 0 ? ` (${data.findings.join('; ')})` : ''}`}
            >
                {/* Tooth Number & Treatment Status Indicator */}
                <span className="w-full flex items-center justify-between px-0.5">
                    <span className={`text-[10px] font-bold leading-none ${data.status === 'missing' ? 'line-through text-slate-200' : conditionConfig.text}`}>
                        {num}
                    </span>
                    {data.treatment_status && data.treatment_status !== 'existing' && (
                        <span
                            className={`w-1.5 h-1.5 rounded-full ${
                                data.treatment_status === 'proposed'
                                    ? 'bg-amber-500'
                                    : data.treatment_status === 'completed'
                                    ? 'bg-emerald-600'
                                    : 'bg-[#0d9488]'
                            }`}
                            title={`Treatment Status: ${data.treatment_status}`}
                        />
                    )}
                </span>

                {/* 5-Surface Interactive Anatomical SVG Diagram (M, D, B/F, L/P, O/I) */}
                <svg
                    viewBox="0 0 40 40"
                    className="w-7 h-7 sm:w-8 sm:h-8 my-0.5"
                    data-testid={`tooth-svg-${num}`}
                >
                    {/* Top Trapezoid (Buccal on Upper, Lingual on Lower) */}
                    <polygon
                        points="2,2 38,2 28,12 12,12"
                        fill={getSurfaceFill(data, topSurface)}
                        stroke="#475569"
                        strokeWidth="1.2"
                        onClick={(e) => {
                            e.stopPropagation();
                            toggleToothSelection(num, topSurface);
                        }}
                    >
                        <title>{`Tooth ${num} Surface ${topSurface}`}</title>
                    </polygon>

                    {/* Bottom Trapezoid (Lingual on Upper, Buccal on Lower) */}
                    <polygon
                        points="12,28 28,28 38,38 2,38"
                        fill={getSurfaceFill(data, bottomSurface)}
                        stroke="#475569"
                        strokeWidth="1.2"
                        onClick={(e) => {
                            e.stopPropagation();
                            toggleToothSelection(num, bottomSurface);
                        }}
                    >
                        <title>{`Tooth ${num} Surface ${bottomSurface}`}</title>
                    </polygon>

                    {/* Left Trapezoid (Distal on Q1/Q4, Mesial on Q2/Q3) */}
                    <polygon
                        points="2,2 12,12 12,28 2,38"
                        fill={getSurfaceFill(data, leftSurface)}
                        stroke="#475569"
                        strokeWidth="1.2"
                        onClick={(e) => {
                            e.stopPropagation();
                            toggleToothSelection(num, leftSurface);
                        }}
                    >
                        <title>{`Tooth ${num} Surface ${leftSurface}`}</title>
                    </polygon>

                    {/* Right Trapezoid (Mesial on Q1/Q4, Distal on Q2/Q3) */}
                    <polygon
                        points="28,12 38,2 38,38 28,28"
                        fill={getSurfaceFill(data, rightSurface)}
                        stroke="#475569"
                        strokeWidth="1.2"
                        onClick={(e) => {
                            e.stopPropagation();
                            toggleToothSelection(num, rightSurface);
                        }}
                    >
                        <title>{`Tooth ${num} Surface ${rightSurface}`}</title>
                    </polygon>

                    {/* Center Square (Occlusal / Incisal O) */}
                    <rect
                        x="12"
                        y="12"
                        width="16"
                        height="16"
                        fill={getSurfaceFill(data, 'O')}
                        stroke="#475569"
                        strokeWidth="1.2"
                        onClick={(e) => {
                            e.stopPropagation();
                            toggleToothSelection(num, 'O');
                        }}
                    >
                        <title>{`Tooth ${num} Surface O (Occlusal/Incisal)`}</title>
                    </rect>

                    {/* Missing / Extracted X Overlay */}
                    {data.status === 'missing' && (
                        <>
                            <line x1="4" y1="4" x2="36" y2="36" stroke="#f8fafc" strokeWidth="2.5" />
                            <line x1="36" y1="4" x2="4" y2="36" stroke="#f8fafc" strokeWidth="2.5" />
                        </>
                    )}

                    {/* Extraction Indicated Red X Overlay */}
                    {data.status === 'extraction_indicated' && (
                        <>
                            <line x1="4" y1="4" x2="36" y2="36" stroke="#dc2626" strokeWidth="2.2" />
                            <line x1="36" y1="4" x2="4" y2="36" stroke="#dc2626" strokeWidth="2.2" />
                        </>
                    )}
                </svg>

                {/* Surface / Condition Footer Label */}
                {data.surfaces.length > 0 && data.status !== 'missing' ? (
                    <span className="text-[8px] font-mono font-bold tracking-tighter text-[#122a50] bg-white/90 px-1 rounded leading-none">
                        {data.surfaces.join('')}
                    </span>
                ) : (
                    <span className="text-[8px] uppercase tracking-tighter opacity-75 font-semibold leading-none">
                        {data.status === 'sound' ? 'OK' : data.status.slice(0, 4)}
                    </span>
                )}
            </button>
        );
    };

    return (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden" data-testid="odontogram-section">
            {/* Header Toolbar */}
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
                <div className="flex items-center gap-3 flex-wrap">
                    <div className="flex items-center gap-2">
                        <span className="p-1.5 bg-blue-50 text-blue-600 rounded-lg">
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                            </svg>
                        </span>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900 leading-tight">
                                Interactive 5-Surface Odontogram
                            </h3>
                            <p className="text-[11px] text-slate-500">
                                FDI Adult (11–48) &amp; Pediatric Deciduous (51–85) · Surface &amp; Treatment Chart
                            </p>
                        </div>
                    </div>

                    {/* Dentition Mode Switcher */}
                    <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5 border border-slate-200" data-testid="dentition-switcher">
                        <button
                            type="button"
                            data-testid="dentition-btn-permanent"
                            onClick={() => setDentitionMode('permanent')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                                dentitionMode === 'permanent' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                        >
                            Permanent (11–48)
                        </button>
                        <button
                            type="button"
                            data-testid="dentition-btn-primary"
                            onClick={() => setDentitionMode('primary')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                                dentitionMode === 'primary' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                        >
                            Primary / Child (51–85)
                        </button>
                        <button
                            type="button"
                            data-testid="dentition-btn-mixed"
                            onClick={() => setDentitionMode('mixed')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                                dentitionMode === 'mixed' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                        >
                            Mixed Dentition
                        </button>
                    </div>
                </div>

                {/* Selection Controls */}
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200" data-testid="odontogram-selected-badge">
                        Selected: {sortedSelectedTeeth.length > 0 ? sortedSelectedTeeth.join(', ') : 'None'}
                        {selectedSurfaces.length > 0 ? ` (${selectedSurfaces.join('')})` : ''}
                    </span>

                    <button
                        type="button"
                        data-testid="odontogram-add-row-btn"
                        onClick={handleAddRowForSelected}
                        disabled={sortedSelectedTeeth.length === 0 || isLocked}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer ${
                            sortedSelectedTeeth.length > 0 && !isLocked
                                ? 'bg-[#0d9488] text-white hover:bg-[#0f766e] active:bg-[#115e59]'
                                : 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                        }`}
                        title="Add row in Digital Index Card prefilled with selected tooth numbers"
                    >
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        <span>Add Row for Selected</span>
                    </button>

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
                        Mark Condition / Surface
                    </button>

                    <button
                        type="button"
                        onClick={handleClearToHealthy}
                        disabled={sortedSelectedTeeth.length === 0 || isLocked || isSubmitting}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            sortedSelectedTeeth.length > 0 && !isLocked
                                ? 'bg-white border-slate-300 text-emerald-700 hover:bg-emerald-50'
                                : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                        }`}
                    >
                        Mark Sound
                    </button>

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

            {errorMessage && (
                <div className="mx-4 mt-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between">
                    <span>{errorMessage}</span>
                    <button type="button" onClick={() => setErrorMessage(null)} className="text-rose-500 hover:text-rose-700 text-xs font-bold">✕</button>
                </div>
            )}

            {/* Status Color Legend */}
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
                {Object.entries(CONDITION_COLORS).map(([key, cfg]) => (
                    <div key={key} className="inline-flex items-center gap-1.5">
                        <span className={`w-2.5 h-2.5 rounded-xs border ${cfg.bg} ${cfg.border}`} />
                        <span>{cfg.label}</span>
                    </div>
                ))}
            </div>

            {/* Odontogram Arches */}
            <div className="p-4 sm:p-6 overflow-x-auto">
                <div className="min-w-[680px] max-w-5xl mx-auto space-y-6">
                    {/* PERMANENT ADULT ARCHES */}
                    {(dentitionMode === 'permanent' || dentitionMode === 'mixed') && (
                        <>
                            <div>
                                <div className="text-center mb-1.5">
                                    <span className="text-[10px] font-bold tracking-wider uppercase text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                                        Permanent Upper Arch (Maxillary 18–11 | 21–28)
                                    </span>
                                </div>
                                <div className="flex items-center justify-center gap-4">
                                    <div className="flex items-center gap-1 p-2 bg-slate-50/60 rounded-xl border border-slate-100">
                                        <span className="text-[10px] font-bold text-slate-400 rotate-180 mr-1" style={{ writingMode: 'vertical-rl' }}>
                                            Q1 (Right)
                                        </span>
                                        {PERMANENT_QUADRANTS.upper_right.map(renderToothBox)}
                                    </div>
                                    <div className="h-16 w-px bg-slate-300" />
                                    <div className="flex items-center gap-1 p-2 bg-slate-50/60 rounded-xl border border-slate-100">
                                        {PERMANENT_QUADRANTS.upper_left.map(renderToothBox)}
                                        <span className="text-[10px] font-bold text-slate-400 ml-1" style={{ writingMode: 'vertical-rl' }}>
                                            Q2 (Left)
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div>
                                <div className="text-center mb-1.5">
                                    <span className="text-[10px] font-bold tracking-wider uppercase text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                                        Permanent Lower Arch (Mandibular 48–41 | 31–38)
                                    </span>
                                </div>
                                <div className="flex items-center justify-center gap-4">
                                    <div className="flex items-center gap-1 p-2 bg-slate-50/60 rounded-xl border border-slate-100">
                                        <span className="text-[10px] font-bold text-slate-400 rotate-180 mr-1" style={{ writingMode: 'vertical-rl' }}>
                                            Q4 (Right)
                                        </span>
                                        {PERMANENT_QUADRANTS.lower_right.map(renderToothBox)}
                                    </div>
                                    <div className="h-16 w-px bg-slate-300" />
                                    <div className="flex items-center gap-1 p-2 bg-slate-50/60 rounded-xl border border-slate-100">
                                        {PERMANENT_QUADRANTS.lower_left.map(renderToothBox)}
                                        <span className="text-[10px] font-bold text-slate-400 ml-1" style={{ writingMode: 'vertical-rl' }}>
                                            Q3 (Left)
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </>
                    )}

                    {/* PRIMARY / DECIDUOUS PEDIATRIC ARCHES */}
                    {(dentitionMode === 'primary' || dentitionMode === 'mixed') && (
                        <>
                            <div>
                                <div className="text-center mb-1.5">
                                    <span className="text-[10px] font-bold tracking-wider uppercase text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                                        Primary / Deciduous Upper Arch (55–51 | 61–65)
                                    </span>
                                </div>
                                <div className="flex items-center justify-center gap-4">
                                    <div className="flex items-center gap-1 p-2 bg-amber-50/30 rounded-xl border border-amber-100">
                                        <span className="text-[10px] font-bold text-amber-500 rotate-180 mr-1" style={{ writingMode: 'vertical-rl' }}>
                                            Q5 (Right)
                                        </span>
                                        {PRIMARY_QUADRANTS.upper_right.map(renderToothBox)}
                                    </div>
                                    <div className="h-16 w-px bg-amber-300" />
                                    <div className="flex items-center gap-1 p-2 bg-amber-50/30 rounded-xl border border-amber-100">
                                        {PRIMARY_QUADRANTS.upper_left.map(renderToothBox)}
                                        <span className="text-[10px] font-bold text-amber-500 ml-1" style={{ writingMode: 'vertical-rl' }}>
                                            Q6 (Left)
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div>
                                <div className="text-center mb-1.5">
                                    <span className="text-[10px] font-bold tracking-wider uppercase text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                                        Primary / Deciduous Lower Arch (85–81 | 71–75)
                                    </span>
                                </div>
                                <div className="flex items-center justify-center gap-4">
                                    <div className="flex items-center gap-1 p-2 bg-amber-50/30 rounded-xl border border-amber-100">
                                        <span className="text-[10px] font-bold text-amber-500 rotate-180 mr-1" style={{ writingMode: 'vertical-rl' }}>
                                            Q8 (Right)
                                        </span>
                                        {PRIMARY_QUADRANTS.lower_right.map(renderToothBox)}
                                    </div>
                                    <div className="h-16 w-px bg-amber-300" />
                                    <div className="flex items-center gap-1 p-2 bg-amber-50/30 rounded-xl border border-amber-100">
                                        {PRIMARY_QUADRANTS.lower_left.map(renderToothBox)}
                                        <span className="text-[10px] font-bold text-amber-500 ml-1" style={{ writingMode: 'vertical-rl' }}>
                                            Q7 (Left)
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Hover / Focus Tooltip & Keyboard Surface Controls */}
            <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-200 text-xs min-h-[48px] flex items-center justify-between flex-wrap gap-2">
                {hoveredTooth ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="font-bold text-slate-900">
                            Tooth #{hoveredTooth.tooth_number} ({hoveredTooth.arch === 'upper' ? 'Maxillary' : 'Mandibular'})
                        </span>
                        <span className="text-slate-600">
                            Condition: <strong className="capitalize">{hoveredTooth.status.replace('_', ' ')}</strong>
                        </span>
                        {hoveredTooth.treatment_status && (
                            <span className="text-slate-600">
                                State: <strong className="uppercase">{hoveredTooth.treatment_status.replace('_', ' ')}</strong>
                            </span>
                        )}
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
                            <span className="text-slate-500 text-[11px]">
                                Last recorded: {hoveredTooth.last_date}
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={() => setInspectTooth(hoveredTooth)}
                            className="text-[#0d9488] hover:text-[#0f766e] font-semibold underline cursor-pointer"
                        >
                            View History ({hoveredTooth.history.length})
                        </button>
                    </div>
                ) : (
                    <span className="text-slate-500 text-[11px]">
                        Click or press Space/Enter on any tooth to select · Click an SVG surface (M, O, D, B, L) or use Surface buttons when selected · Double-click tooth or use &quot;View History&quot; to inspect history
                    </span>
                )}
                {sortedSelectedTeeth.length > 0 && !isLocked && (
                    <div className="flex items-center gap-1" role="group" aria-label="Quick surface selection for selected teeth">
                        <span className="text-[11px] font-semibold text-slate-600 mr-1">Surfaces:</span>
                        {(['M', 'O', 'D', 'B', 'L'] as const).map((surf) => {
                            const active = selectedSurfaces.includes(surf);
                            return (
                                <button
                                    key={surf}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => toggleSurface(surf)}
                                    className={`px-2 py-0.5 rounded text-[11px] font-bold border transition-colors cursor-pointer ${
                                        active
                                            ? 'bg-[#0d9488] text-white border-[#0d9488]'
                                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                    }`}
                                >
                                    {surf}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Modal: Mark Condition, Surfaces & Treatment Sync */}
            {isConditionModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="odontogramConditionModalTitle"
                    onClick={() => !isSubmitting && setIsConditionModalOpen(false)}
                >
                    <div
                        className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div>
                                <h3 id="odontogramConditionModalTitle" className="text-base font-bold text-slate-900">
                                    Record Tooth Condition &amp; Treatment State
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Selected teeth: <strong className="text-[#0d9488] font-mono">#{sortedSelectedTeeth.join(', #')}</strong>
                                </p>
                            </div>
                            <button
                                type="button"
                                aria-label="Close"
                                onClick={() => setIsConditionModalOpen(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 text-lg font-bold cursor-pointer"
                            >
                                &times;
                            </button>
                        </div>

                        {/* Treatment State (Existing Finding vs Proposed vs In-Progress vs Completed) */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                Clinical Record Classification
                            </label>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {[
                                    { key: 'existing', label: 'Existing Finding' },
                                    { key: 'proposed', label: 'Planned / Proposed' },
                                    { key: 'in_progress', label: 'In Progress' },
                                    { key: 'completed', label: 'Completed Today' },
                                ].map((st) => (
                                    <button
                                        key={st.key}
                                        type="button"
                                        onClick={() => setTreatmentStatus(st.key as any)}
                                        className={`px-2.5 py-2 rounded-xl border text-xs font-bold transition ${
                                            treatmentStatus === st.key
                                                ? 'bg-[#122a50] text-white border-[#122a50]'
                                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                        }`}
                                    >
                                        {st.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Condition Radio Grid */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                                Tooth Condition / Restoration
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
                                Affected Tooth Surfaces (5-Surface Standard)
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {[
                                    { key: 'M', label: 'Mesial (M)' },
                                    { key: 'O', label: 'Occlusal/Incisal (O/I)' },
                                    { key: 'D', label: 'Distal (D)' },
                                    { key: 'B', label: 'Buccal/Facial (B/F)' },
                                    { key: 'L', label: 'Lingual/Palatal (L/P)' },
                                ].map(s => {
                                    const active = selectedSurfaces.includes(s.key);
                                    return (
                                        <button
                                            key={s.key}
                                            type="button"
                                            onClick={() => toggleSurface(s.key)}
                                            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                                                active
                                                    ? 'bg-[#0d9488] text-white border-[#0d9488] shadow-xs'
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

                        {/* Optional Bi-Directional Sync to Digital Index Card */}
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={syncToLedger}
                                    onChange={(e) => setSyncToLedger(e.target.checked)}
                                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                />
                                <span className="text-xs font-bold text-slate-800">
                                    Also add procedure entry to Digital Index Card (Treatment Ledger)
                                </span>
                            </label>
                            {syncToLedger && (
                                <div className="grid grid-cols-3 gap-2 pt-1">
                                    <div className="col-span-2">
                                        <input
                                            type="text"
                                            value={procedureName}
                                            onChange={(e) => setProcedureName(e.target.value)}
                                            placeholder="Procedure name (e.g. Composite Restoration)"
                                            className="w-full text-xs rounded-lg border border-slate-300 p-1.5 bg-white"
                                        />
                                    </div>
                                    <div>
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={procedureFee}
                                            onChange={(e) => setProcedureFee(e.target.value)}
                                            placeholder="Fee (₱)"
                                            className="w-full text-xs rounded-lg border border-slate-300 p-1.5 bg-white font-mono text-right"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Severity & Notes */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Severity
                                </label>
                                <select
                                    value={conditionSeverity}
                                    onChange={(e) => setConditionSeverity(e.target.value)}
                                    className="w-full text-xs rounded-lg border border-slate-300 p-2 focus:ring-2 focus:ring-blue-500"
                                >
                                    <option value="superficial">Superficial</option>
                                    <option value="moderate">Moderate</option>
                                    <option value="severe">Severe / Deep</option>
                                </select>
                            </div>

                            <div className="sm:col-span-2">
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Clinical Finding / Notes
                                </label>
                                <input
                                    type="text"
                                    value={conditionNotes}
                                    onChange={(e) => setConditionNotes(e.target.value)}
                                    placeholder="Observations, shade, material, or instructions..."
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
                                className="px-5 py-2 rounded-lg text-xs font-semibold bg-[#0d9488] text-white hover:bg-[#0f766e] active:bg-[#115e59] shadow-xs disabled:opacity-50 cursor-pointer"
                            >
                                {isSubmitting ? 'Saving...' : 'Save Condition'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Tooth History Drawer / Modal */}
            {inspectTooth && (
                <div
                    className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="odontogramHistoryModalTitle"
                    onClick={() => setInspectTooth(null)}
                >
                    <div
                        className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-3"
                        data-testid="tooth-history-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                            <h4 id="odontogramHistoryModalTitle" className="text-sm font-bold text-slate-900">
                                Tooth #{inspectTooth.tooth_number} Clinical History
                            </h4>
                            <button
                                type="button"
                                aria-label="Close"
                                onClick={() => setInspectTooth(null)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 font-bold cursor-pointer"
                            >
                                &times;
                            </button>
                        </div>
                        <div className="max-h-64 overflow-y-auto space-y-2 text-xs">
                            {inspectTooth.history.length === 0 ? (
                                <p className="text-slate-500 py-4 text-center">No prior explicit tooth condition entries recorded.</p>
                            ) : (
                                inspectTooth.history.map((h) => (
                                    <div key={h.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <div className="flex justify-between font-bold text-slate-800">
                                            <span className="uppercase">{h.condition} ({h.surface || 'whole'})</span>
                                            <span className="text-slate-400">{h.recorded_at?.slice(0, 10)}</span>
                                        </div>
                                        <div className="text-slate-600 mt-0.5">
                                            By: {h.recorded_by} • State: {h.treatment_status || 'existing'}
                                        </div>
                                        {h.notes && <div className="text-slate-700 mt-1 italic">{h.notes}</div>}
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
