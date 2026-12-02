import { useState } from 'react';

export interface ToothSurfaceCondition {
    M?: string;
    D?: string;
    B?: string;
    L?: string;
    O?: string;
}

export interface AnatomicalTooth {
    number: number;
    name: string;
    quadrant: number;
    arch: 'upper' | 'lower';
    status: 'sound' | 'caries' | 'restored' | 'crown' | 'rct' | 'missing' | 'extraction_indicated' | 'implant';
    surfaces?: ToothSurfaceCondition;
    conditionName: string;
    treatmentNote?: string;
    fee?: string;
}

const CONDITION_STYLES: Record<string, { fill: string; bg: string; text: string; border: string; label: string }> = {
    sound: { fill: '#FFFFFF', bg: 'bg-white', text: 'text-slate-700', border: 'border-slate-200', label: 'Sound / Healthy' },
    caries: { fill: '#F59E0B', bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-300', label: 'Caries / Cavity' },
    restored: { fill: '#10B981', bg: 'bg-emerald-50', text: 'text-emerald-900', border: 'border-emerald-300', label: 'Composite Restoration' },
    crown: { fill: '#3B82F6', bg: 'bg-blue-50', text: 'text-blue-900', border: 'border-blue-300', label: 'Porcelain Crown' },
    rct: { fill: '#F43F5E', bg: 'bg-rose-50', text: 'text-rose-900', border: 'border-rose-300', label: 'Endodontic / RCT' },
    missing: { fill: '#475569', bg: 'bg-slate-100', text: 'text-slate-400', border: 'border-slate-300', label: 'Missing / Extracted' },
    extraction_indicated: { fill: '#EA580C', bg: 'bg-orange-50', text: 'text-orange-900', border: 'border-orange-300', label: 'Extraction Indicated' },
    implant: { fill: '#8B5CF6', bg: 'bg-purple-50', text: 'text-purple-900', border: 'border-purple-300', label: 'Titanium Implant' },
};

// Preset clinical case for authentic demonstration
const DEFAULT_CLINICAL_TEETH: Record<number, Partial<AnatomicalTooth>> = {
    18: { status: 'missing', conditionName: 'Congenitally Missing', treatmentNote: 'No intervention required' },
    16: { status: 'restored', surfaces: { O: 'restored', M: 'restored' }, conditionName: 'MO Composite Restoration', treatmentNote: 'Intact margins, satisfactory', fee: '₱2,800.00' },
    21: { status: 'crown', surfaces: { M: 'crown', D: 'crown', B: 'crown', L: 'crown', O: 'crown' }, conditionName: 'Full Ceramic Crown', treatmentNote: 'Aesthetic shade B1, healthy gingiva', fee: '₱18,000.00' },
    26: { status: 'rct', surfaces: { O: 'restored', M: 'restored' }, conditionName: 'Obturated Root Canal (RCT)', treatmentNote: 'Asymptomatic, scheduled for core buildup', fee: '₱12,500.00' },
    28: { status: 'missing', conditionName: 'Surgically Extracted', treatmentNote: 'Fully healed alveolus' },
    38: { status: 'missing', conditionName: 'Impacted - Extracted', treatmentNote: 'Healed' },
    36: { status: 'restored', surfaces: { O: 'restored', D: 'restored' }, conditionName: 'DO Amalgam Replaced with Composite', treatmentNote: 'Good contact point', fee: '₱2,500.00' },
    46: { status: 'caries', surfaces: { O: 'caries', D: 'caries' }, conditionName: 'Distal-Occlusal Caries (Dentin)', treatmentNote: 'Active lesion requiring DO composite restoration', fee: '₱3,200.00' },
    47: { status: 'extraction_indicated', conditionName: 'Severe Bone Resorption / Grade III Mobility', treatmentNote: 'Surgical extraction indicated', fee: '₱4,500.00' },
    48: { status: 'missing', conditionName: 'Previously Extracted', treatmentNote: 'Unremarkable' },
};

function getToothName(num: number): string {
    const names: Record<number, string> = {
        18: 'Maxillary Right 3rd Molar', 17: 'Maxillary Right 2nd Molar', 16: 'Maxillary Right 1st Molar',
        15: 'Maxillary Right 2nd Premolar', 14: 'Maxillary Right 1st Premolar', 13: 'Maxillary Right Canine',
        12: 'Maxillary Right Lateral Incisor', 11: 'Maxillary Right Central Incisor',
        21: 'Maxillary Left Central Incisor', 22: 'Maxillary Left Lateral Incisor', 23: 'Maxillary Left Canine',
        24: 'Maxillary Left 1st Premolar', 25: 'Maxillary Left 2nd Premolar', 26: 'Maxillary Left 1st Molar',
        27: 'Maxillary Left 2nd Molar', 28: 'Maxillary Left 3rd Molar',
        48: 'Mandibular Right 3rd Molar', 47: 'Mandibular Right 2nd Molar', 46: 'Mandibular Right 1st Molar',
        45: 'Mandibular Right 2nd Premolar', 44: 'Mandibular Right 1st Premolar', 43: 'Mandibular Right Canine',
        42: 'Mandibular Right Lateral Incisor', 41: 'Mandibular Right Central Incisor',
        31: 'Mandibular Left Central Incisor', 32: 'Mandibular Left Lateral Incisor', 33: 'Mandibular Left Canine',
        34: 'Mandibular Left 1st Premolar', 35: 'Mandibular Left 2nd Premolar', 36: 'Mandibular Left 1st Molar',
        37: 'Mandibular Left 2nd Molar', 38: 'Mandibular Left 3rd Molar',
    };
    return names[num] || `Tooth #${num}`;
}

export function AnatomicalOdontogram({
    className = '',
    interactive = true,
}: {
    className?: string;
    interactive?: boolean;
}) {
    const [selectedTooth, setSelectedTooth] = useState<number>(46);
    const [hoveredTooth, setHoveredTooth] = useState<number | null>(null);

    const upperArch = [
        18, 17, 16, 15, 14, 13, 12, 11,
        21, 22, 23, 24, 25, 26, 27, 28,
    ];

    const lowerArch = [
        48, 47, 46, 45, 44, 43, 42, 41,
        31, 32, 33, 34, 35, 36, 37, 38,
    ];

    const resolveToothData = (num: number): AnatomicalTooth => {
        const quad = Number(String(num)[0]);
        const arch = quad === 1 || quad === 2 ? 'upper' : 'lower';
        const override = DEFAULT_CLINICAL_TEETH[num] || {};
        const status = override.status || 'sound';

        return {
            number: num,
            name: getToothName(num),
            quadrant: quad,
            arch,
            status,
            surfaces: override.surfaces,
            conditionName: override.conditionName || (status === 'sound' ? 'Intact Surface / No Caries' : 'Recorded Condition'),
            treatmentNote: override.treatmentNote || (status === 'sound' ? 'Routine hygiene maintenance' : undefined),
            fee: override.fee,
        };
    };

    const activeToothData = resolveToothData(hoveredTooth || selectedTooth);

    const renderToothSvg = (tooth: AnatomicalTooth) => {
        const isRight = tooth.quadrant === 1 || tooth.quadrant === 4;
        const leftSurf = isRight ? 'D' : 'M';
        const rightSurf = isRight ? 'M' : 'D';
        const topSurf = tooth.arch === 'upper' ? 'B' : 'L';
        const bottomSurf = tooth.arch === 'upper' ? 'L' : 'B';

        const getFill = (surf: string) => {
            if (tooth.status === 'missing') return '#475569';
            if (tooth.surfaces?.[surf as keyof ToothSurfaceCondition]) {
                const cond = tooth.surfaces[surf as keyof ToothSurfaceCondition]!;
                return CONDITION_STYLES[cond]?.fill || '#FFFFFF';
            }
            if (tooth.status !== 'sound' && !tooth.surfaces) {
                return CONDITION_STYLES[tooth.status]?.fill || '#FFFFFF';
            }
            return '#FFFFFF';
        };

        const isCurrent = selectedTooth === tooth.number;
        const isHovered = hoveredTooth === tooth.number;

        return (
            <button
                key={tooth.number}
                type="button"
                onClick={() => setSelectedTooth(tooth.number)}
                onMouseEnter={() => setHoveredTooth(tooth.number)}
                onMouseLeave={() => setHoveredTooth(null)}
                aria-label={`Tooth ${tooth.number}: ${tooth.conditionName}`}
                className={`group relative flex flex-col items-center justify-between p-1 rounded-lg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] ${
                    isCurrent
                        ? 'bg-teal-50/80 ring-2 ring-[#0d9488] shadow-sm scale-105 z-10'
                        : isHovered
                        ? 'bg-slate-100/90 scale-102'
                        : 'bg-white hover:bg-slate-50 border border-slate-200/60'
                }`}
            >
                {/* Tooth Number */}
                <span className={`text-[10px] font-bold font-mono leading-none ${
                    tooth.status === 'missing'
                        ? 'line-through text-slate-400'
                        : isCurrent
                        ? 'text-[#0d9488]'
                        : 'text-slate-600'
                }`}>
                    {tooth.number}
                </span>

                {/* 5-Surface Anatomical Diagram (Vector Trapezoids) */}
                <svg viewBox="0 0 36 36" className="w-6 h-6 sm:w-7 sm:h-7 my-1 drop-shadow-2xs">
                    {/* Top Surface (Buccal/Lingual) */}
                    <polygon
                        points="2,2 34,2 26,10 10,10"
                        fill={getFill(topSurf)}
                        stroke="#64748B"
                        strokeWidth="1.2"
                    />
                    {/* Bottom Surface (Lingual/Buccal) */}
                    <polygon
                        points="10,26 26,26 34,34 2,34"
                        fill={getFill(bottomSurf)}
                        stroke="#64748B"
                        strokeWidth="1.2"
                    />
                    {/* Left Surface (Distal/Mesial) */}
                    <polygon
                        points="2,2 10,10 10,26 2,34"
                        fill={getFill(leftSurf)}
                        stroke="#64748B"
                        strokeWidth="1.2"
                    />
                    {/* Right Surface (Mesial/Distal) */}
                    <polygon
                        points="34,2 26,10 26,26 34,34"
                        fill={getFill(rightSurf)}
                        stroke="#64748B"
                        strokeWidth="1.2"
                    />
                    {/* Center Surface (Occlusal / Incisal) */}
                    <rect
                        x="10"
                        y="10"
                        width="16"
                        height="16"
                        fill={getFill('O')}
                        stroke="#64748B"
                        strokeWidth="1.2"
                    />

                    {/* Strikethrough line for extracted teeth */}
                    {tooth.status === 'missing' && (
                        <line x1="4" y1="4" x2="32" y2="32" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" />
                    )}
                </svg>

                {/* Status Dot */}
                <span className={`w-1.5 h-1.5 rounded-full ${
                    tooth.status === 'caries'
                        ? 'bg-amber-500 ring-2 ring-amber-200'
                        : tooth.status === 'restored'
                        ? 'bg-emerald-500'
                        : tooth.status === 'crown'
                        ? 'bg-blue-500'
                        : tooth.status === 'rct'
                        ? 'bg-rose-500'
                        : tooth.status === 'missing'
                        ? 'bg-slate-400'
                        : 'bg-transparent'
                }`} />
            </button>
        );
    };

    return (
        <div className={`rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-5 ${className}`}>
            {/* Header Toolbar */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-[#0d9488]">FDI International Standard</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold">
                            32 Teeth · 5 Surfaces
                        </span>
                    </div>
                    <div className="text-sm sm:text-base font-extrabold text-[#122a50] tracking-tight mt-0.5">
                        Anatomical Graphical Odontogram
                    </div>
                </div>

                {/* Condition Legend */}
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-600">
                    <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                        <span>Caries</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                        <span>Restored</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" />
                        <span>Crown</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                        <span>RCT</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-slate-400" />
                        <span>Missing</span>
                    </span>
                </div>
            </div>

            {/* Arch Grids */}
            <div className="space-y-4 overflow-x-auto pb-2">
                {/* Maxillary Upper Arch */}
                <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-1">
                        <span>Maxillary Arch (Upper) &bull; Q1 Right</span>
                        <span>Q2 Left &bull; Midline &darr;</span>
                    </div>
                    <div className="grid grid-cols-16 gap-1 min-w-[580px]">
                        {upperArch.map((num) => renderToothSvg(resolveToothData(num)))}
                    </div>
                </div>

                {/* Arch Divider with midline marker */}
                <div className="relative py-1 flex items-center justify-center">
                    <div className="w-full border-t border-slate-200/70" />
                    <span className="absolute bg-white px-3 text-[10px] font-mono text-slate-400 uppercase tracking-widest font-bold">
                        Occlusal Plane
                    </span>
                </div>

                {/* Mandibular Lower Arch */}
                <div className="space-y-1">
                    <div className="grid grid-cols-16 gap-1 min-w-[580px]">
                        {lowerArch.map((num) => renderToothSvg(resolveToothData(num)))}
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-1">
                        <span>Mandibular Arch (Lower) &bull; Q4 Right</span>
                        <span>Q3 Left &bull; Midline &uarr;</span>
                    </div>
                </div>
            </div>

            {/* Selected Tooth Detail Inspector (Live Clinical Insight) */}
            {interactive && activeToothData && (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center font-mono font-black text-sm text-[#122a50] shadow-2xs shrink-0">
                            #{activeToothData.number}
                        </div>
                        <div className="space-y-0.5">
                            <div className="font-bold text-slate-900 flex items-center gap-2">
                                <span>{activeToothData.name}</span>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                    CONDITION_STYLES[activeToothData.status]?.bg || 'bg-slate-100'
                                } ${
                                    CONDITION_STYLES[activeToothData.status]?.text || 'text-slate-700'
                                }`}>
                                    {CONDITION_STYLES[activeToothData.status]?.label}
                                </span>
                            </div>
                            <p className="text-slate-600">{activeToothData.treatmentNote}</p>
                        </div>
                    </div>

                    {activeToothData.fee && (
                        <div className="text-right sm:shrink-0 self-end sm:self-auto">
                            <div className="text-[10px] uppercase font-semibold text-slate-400">Scheduled Procedure Fee</div>
                            <div className="font-bold font-mono text-sm text-[#122a50]">{activeToothData.fee}</div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default AnatomicalOdontogram;
