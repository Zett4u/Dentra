export interface ThermalTicketSlipProps {
    clinicName?: string | null;
    subtitle?: string;
    queueCode: string;
    queueNumber: number;
    arrivalTime: string;
    doctorName: string;
}

/**
 * Shared 80mm thermal printer queue ticket slip (`#thermal-ticket-print`).
 * Reused by Staff Reception Dashboard and Doctor Command Center (DCC).
 */
export function ThermalTicketSlip({
    clinicName,
    subtitle = 'Main Branch',
    queueCode,
    queueNumber,
    arrivalTime,
    doctorName,
}: ThermalTicketSlipProps) {
    const resolvedClinicName = (clinicName || '').trim() || 'Dental Clinic';

    return (
        <div id="thermal-ticket-print" className="hidden print:block font-mono text-black">
            <style>{`
                @media print {
                    body * {
                        visibility: hidden !important;
                    }
                    #thermal-ticket-print, #thermal-ticket-print * {
                        visibility: visible !important;
                    }
                    #thermal-ticket-print {
                        position: fixed !important;
                        left: 0 !important;
                        top: 0 !important;
                        width: 80mm !important;
                        display: block !important;
                        padding: 12px !important;
                        font-family: monospace !important;
                        color: #000 !important;
                    }
                }
            `}</style>
            <div style={{ textAlign: 'center', width: '74mm', margin: '0 auto' }}>
                <h2 style={{ fontSize: '15px', fontWeight: 'bold', margin: '0 0 2px', textTransform: 'uppercase' }}>
                    {resolvedClinicName}
                </h2>
                <div style={{ fontSize: '11px', color: '#333', marginBottom: '6px' }}>
                    {subtitle}
                </div>
                <div style={{ borderTop: '1px dashed #000', borderBottom: '1px dashed #000', padding: '10px 0', margin: '8px 0' }}>
                    <div style={{ fontSize: '11px', fontWeight: 'bold', letterSpacing: '1px' }}>QUEUE TICKET</div>
                    <div style={{ fontSize: '36px', fontWeight: '900', letterSpacing: '2px', margin: '4px 0' }}>
                        {queueCode}
                    </div>
                    <div style={{ fontSize: '11px' }}>Position #{queueNumber} in Line</div>
                </div>
                <table style={{ width: '100%', fontSize: '11px', textAlign: 'left', margin: '8px 0' }}>
                    <tbody>
                        <tr>
                            <td style={{ color: '#444' }}>Time:</td>
                            <td style={{ fontWeight: 'bold', textAlign: 'right' }}>{arrivalTime}</td>
                        </tr>
                        <tr>
                            <td style={{ color: '#444' }}>Doctor:</td>
                            <td style={{ fontWeight: 'bold', textAlign: 'right' }}>{doctorName}</td>
                        </tr>
                    </tbody>
                </table>
                <div style={{ borderTop: '1px dashed #000', paddingTop: '8px', marginTop: '8px', fontSize: '10px', color: '#333' }}>
                    Please watch the waiting room screen.<br />
                    Your ticket number will be called.<br />
                    Thank you for your patience!
                </div>
            </div>
        </div>
    );
}

export default ThermalTicketSlip;
