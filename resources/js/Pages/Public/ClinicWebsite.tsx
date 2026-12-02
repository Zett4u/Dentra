import { useState } from 'react';
import { Head } from '@inertiajs/react';
import {
    AlertCircle,
    ArrowRight,
    Award,
    Calendar,
    CheckCircle2,
    Clock,
    Lock,
    MapPin,
    Menu,
    Phone,
    ShieldCheck,
    X,
} from 'lucide-react';

interface ClinicBranch {
    id: number;
    name: string;
    slug: string;
    address: string;
    phone: string;
    reply_to_email: string;
    operating_hours: string;
}

interface ClinicDentist {
    id: number;
    name: string;
    specialization: string;
    prc_license_number: string;
    bio: string;
}

interface ClinicService {
    id: number;
    name: string;
    category: string;
    description: string;
    price: string;
    duration: string;
}

interface ClinicPackage {
    id: number;
    name: string;
    description: string;
    price: string;
    sessions_count: number;
}

interface ClinicBranding {
    name: string;
    slug: string;
    logo_url: string | null;
    headline: string;
    about: string;
    primary_phone: string;
    contact_email: string;
}

interface ClinicWebsiteProps {
    clinic: ClinicBranding;
    branches: ClinicBranch[];
    dentists: ClinicDentist[];
    services: ClinicService[];
    packages: ClinicPackage[];
    corporateHomeUrl?: string;
    appLoginUrl?: string;
}

export default function ClinicWebsite({
    clinic,
    branches = [],
    dentists = [],
    services = [],
    packages = [],
    corporateHomeUrl = '/',
    appLoginUrl = '/login',
}: ClinicWebsiteProps) {
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    // Booking form state
    const [bookingBranchId, setBookingBranchId] = useState<number>(branches[0]?.id || 0);
    const [bookingDentistId, setBookingDentistId] = useState<number | ''>('');
    const [bookingProcedureId, setBookingProcedureId] = useState<number | ''>('');
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [email, setEmail] = useState('');
    const [phone, setPhone] = useState('');
    const [appointmentDay, setAppointmentDay] = useState('');
    const [preferredTime, setPreferredTime] = useState('09:00');
    const [chiefComplaint, setChiefComplaint] = useState('');

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [bookingResult, setBookingResult] = useState<{
        success: boolean;
        reference?: string;
        message?: string;
        appointment?: {
            reference: string;
            clinic: string;
            branch: string;
            date: string;
            time: string;
        };
    } | null>(null);
    const [bookingError, setBookingError] = useState<string | null>(null);

    const handleBookingSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setBookingError(null);

        try {
            const endpoint = window.location.pathname.startsWith('/clinic/')
                ? `${window.location.pathname.replace(/\/$/, '')}/book`
                : '/book';

            const payload = {
                branch_id: bookingBranchId,
                dentist_user_id: bookingDentistId !== '' ? Number(bookingDentistId) : null,
                procedure_id: bookingProcedureId !== '' ? Number(bookingProcedureId) : null,
                first_name: firstName,
                last_name: lastName,
                email,
                phone,
                appointment_day: appointmentDay,
                preferred_time: preferredTime,
                chief_complaint: chiefComplaint,
            };

            const res = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement)?.content || '',
                },
                body: JSON.stringify(payload),
            });

            const data = await res.json();
            if (res.ok && data.success) {
                setBookingResult(data);
            } else {
                setBookingError(data.message || 'Unable to submit appointment request. Please check your contact information.');
            }
        } catch {
            setBookingError('Network error while submitting appointment request. Please call our reception desk directly.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const getInitials = (name: string) => {
        return name
            .split(' ')
            .map((w) => w[0])
            .filter(Boolean)
            .slice(0, 2)
            .join('')
            .toUpperCase() || 'DC';
    };

    return (
        <div className="min-h-screen bg-[#F8F7F4] text-slate-800 antialiased font-sans selection:bg-[#0d9488]/20 selection:text-[#122a50]">
            <Head>
                <title>{`${clinic.name} — Comprehensive Dental Care & Aesthetic Dentistry`}</title>
                <meta name="description" content={clinic.about} />
            </Head>

            {/* 1. Header Navigation */}
            <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 flex items-center justify-between">
                    {/* Brand / Logo */}
                    <div className="flex items-center gap-3">
                        {clinic.logo_url ? (
                            <img
                                src={clinic.logo_url}
                                alt={clinic.name}
                                className="h-10 w-10 rounded-xl object-contain bg-white border border-slate-200/90 p-1 shadow-2xs"
                            />
                        ) : (
                            <div className="h-10 w-10 rounded-xl bg-[#122a50] text-[#c5a059] flex items-center justify-center font-black text-sm shadow-2xs">
                                {getInitials(clinic.name)}
                            </div>
                        )}
                        <div>
                            <span className="block font-extrabold text-base sm:text-lg text-[#122a50] tracking-tight leading-tight">
                                {clinic.name}
                            </span>
                            <span className="block text-[11px] font-medium text-slate-400">
                                Dental & Oral Aesthetics
                            </span>
                        </div>
                    </div>

                    {/* Desktop Navigation Links */}
                    <nav className="hidden lg:flex items-center gap-7 text-xs font-semibold text-slate-600" aria-label="Clinic navigation">
                        <a href="#about" className="hover:text-[#122a50] transition-colors py-2">
                            About Practice
                        </a>
                        <a href="#services" className="hover:text-[#122a50] transition-colors py-2">
                            Dental Services
                        </a>
                        <a href="#dentists" className="hover:text-[#122a50] transition-colors py-2">
                            Our Dentists
                        </a>
                        <a href="#branches" className="hover:text-[#122a50] transition-colors py-2">
                            Branches & Hours
                        </a>
                        <a href="#book" className="hover:text-[#122a50] transition-colors py-2">
                            Book Online
                        </a>
                    </nav>

                    {/* Desktop Right Actions */}
                    <div className="hidden sm:flex items-center gap-3">
                        <a
                            href={appLoginUrl}
                            data-testid="clinic-staff-login-link"
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-[#122a50] bg-white border border-slate-200/80 hover:bg-slate-50 transition-all shadow-2xs"
                            title="Clinic Workforce Login"
                        >
                            <Lock className="w-3.5 h-3.5 text-slate-400" />
                            <span>Staff Login</span>
                        </a>

                        <a
                            href="#book"
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#122a50] text-white text-xs font-semibold hover:bg-[#1b3a6b] transition-all shadow-xs active:scale-98"
                        >
                            <Calendar className="w-3.5 h-3.5 text-[#0d9488]" />
                            <span>Book Appointment</span>
                        </a>
                    </div>

                    {/* Mobile Hamburger */}
                    <div className="flex sm:hidden items-center gap-2">
                        <a
                            href="#book"
                            className="px-3 py-1.5 rounded-lg bg-[#122a50] text-white text-xs font-semibold"
                        >
                            Book
                        </a>
                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                            className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none"
                            aria-label="Toggle navigation menu"
                            aria-expanded={mobileMenuOpen}
                        >
                            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                        </button>
                    </div>
                </div>

                {/* Mobile Dropdown */}
                {mobileMenuOpen && (
                    <div className="lg:hidden border-b border-slate-200 bg-white px-5 py-4 space-y-3">
                        <nav className="flex flex-col space-y-2 text-xs font-semibold text-slate-700">
                            <a href="#about" onClick={() => setMobileMenuOpen(false)} className="py-1 hover:text-[#122a50]">
                                About Practice
                            </a>
                            <a href="#services" onClick={() => setMobileMenuOpen(false)} className="py-1 hover:text-[#122a50]">
                                Dental Services
                            </a>
                            <a href="#dentists" onClick={() => setMobileMenuOpen(false)} className="py-1 hover:text-[#122a50]">
                                Our Dentists
                            </a>
                            <a href="#branches" onClick={() => setMobileMenuOpen(false)} className="py-1 hover:text-[#122a50]">
                                Branches & Hours
                            </a>
                            <a href="#book" onClick={() => setMobileMenuOpen(false)} className="py-1 hover:text-[#122a50]">
                                Book Appointment
                            </a>
                        </nav>
                        <div className="pt-2 border-t border-slate-100">
                            <a
                                href={appLoginUrl}
                                className="block text-center py-2 text-xs font-semibold text-slate-600 bg-slate-50 border border-slate-200 rounded-lg"
                            >
                                Practice Staff Sign In
                            </a>
                        </div>
                    </div>
                )}
            </header>

            {/* 2. Hero Section */}
            <section id="about" className="relative pt-12 pb-16 sm:pt-20 sm:pb-24 border-b border-slate-200/70 overflow-hidden bg-white">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                        <div className="lg:col-span-7 space-y-6">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-[#0d9488]/10 text-[#0f766e] border border-[#0d9488]/20">
                                <Award className="w-3.5 h-3.5" />
                                <span>Verified Dental Practice & Oral Healthcare Center</span>
                            </div>

                            <h1 className="text-3xl sm:text-5xl font-black text-[#122a50] tracking-tight leading-[1.12]">
                                {clinic.headline}
                            </h1>

                            <p className="text-sm sm:text-base text-slate-600 leading-relaxed font-normal max-w-2xl">
                                {clinic.about}
                            </p>

                            <div className="flex flex-wrap items-center gap-3 pt-2">
                                <a
                                    href="#book"
                                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#122a50] text-white text-xs sm:text-sm font-semibold hover:bg-[#1b3a6b] transition-all shadow-xs active:scale-98"
                                >
                                    <span>Request an Appointment</span>
                                    <ArrowRight className="w-4 h-4 text-[#0d9488]" />
                                </a>

                                <a
                                    href={`tel:${clinic.primary_phone}`}
                                    className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-[#F8F7F4] border border-slate-200/90 text-slate-700 text-xs sm:text-sm font-semibold hover:bg-white hover:text-slate-900 transition-all shadow-2xs"
                                >
                                    <Phone className="w-4 h-4 text-[#122a50]" />
                                    <span>{clinic.primary_phone}</span>
                                </a>
                            </div>

                            <div className="grid grid-cols-3 gap-4 pt-6 border-t border-slate-100 text-xs text-slate-600">
                                <div>
                                    <div className="font-bold text-slate-900 text-sm">{dentists.length || 'Attending'} Doctors</div>
                                    <div className="text-slate-400">PRC licensed specialists</div>
                                </div>
                                <div>
                                    <div className="font-bold text-slate-900 text-sm">{branches.length || '1'} Locations</div>
                                    <div className="text-slate-400">Active clinic branches</div>
                                </div>
                                <div>
                                    <div className="font-bold text-slate-900 text-sm">6-Day Availability</div>
                                    <div className="text-slate-400">Walk-in & appointments</div>
                                </div>
                            </div>
                        </div>

                        {/* Right Hero Visual Card */}
                        <div className="lg:col-span-5 bg-[#F8F7F4] rounded-2xl border border-slate-200/90 p-6 space-y-5 shadow-xs">
                            <div className="space-y-1">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-[#0d9488] font-mono">
                                    Practice Information
                                </span>
                                <h3 className="text-lg font-bold text-[#122a50]">Clinical Hours & Ingress</h3>
                            </div>

                            <div className="space-y-3 text-xs">
                                {branches.map((b) => (
                                    <div key={b.id} className="p-3.5 rounded-xl bg-white border border-slate-200/80 space-y-1.5 shadow-2xs">
                                        <div className="flex items-center justify-between font-bold text-[#122a50]">
                                            <span className="flex items-center gap-1.5">
                                                <MapPin className="w-3.5 h-3.5 text-[#0d9488]" />
                                                <span>{b.name}</span>
                                            </span>
                                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                                Open
                                            </span>
                                        </div>
                                        <div className="text-slate-500 pl-5">{b.address}</div>
                                        <div className="text-slate-600 font-mono text-[11px] pl-5 flex items-center gap-2">
                                            <Clock className="w-3 h-3 text-slate-400" />
                                            <span>{b.operating_hours}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/60 text-xs text-blue-900 flex items-start gap-2">
                                <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                                <span>All diagnostic records and clinical charts are protected with patient privacy governance.</span>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* 3. Featured Dental Services */}
            <section id="services" className="py-16 sm:py-24 border-b border-slate-200/70 bg-[#F8F7F4]">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
                    <div className="max-w-3xl space-y-2">
                        <div className="text-xs font-bold uppercase tracking-wider text-[#0d9488]">Clinical Services</div>
                        <h2 className="text-2xl sm:text-4xl font-extrabold text-[#122a50] tracking-tight">
                            Comprehensive Care & Aesthetic Treatments.
                        </h2>
                        <p className="text-sm text-slate-600">
                            Our clinic provides full-spectrum oral health solutions from routine preventive maintenance to advanced restorative procedures.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {services.length > 0 ? (
                            services.map((svc) => (
                                <div
                                    key={svc.id}
                                    className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-2xs hover:border-slate-300 transition-all flex flex-col justify-between space-y-3"
                                >
                                    <div className="space-y-2">
                                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                                            {svc.category}
                                        </span>
                                        <h3 className="text-base font-bold text-[#122a50]">{svc.name}</h3>
                                        <p className="text-xs text-slate-600 leading-relaxed">{svc.description}</p>
                                    </div>
                                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                                        <span className="font-extrabold text-[#122a50]">{svc.price}</span>
                                        <span className="text-slate-400 font-mono text-[11px]">{svc.duration}</span>
                                    </div>
                                </div>
                            ))
                        ) : (
                            <div className="col-span-3 p-8 text-center text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
                                General consultations, cleanings, and diagnostic evaluations available daily. Contact our front desk for custom service inquiries.
                            </div>
                        )}

                        {packages.map((pkg) => (
                            <div
                                key={`pkg-${pkg.id}`}
                                className="p-5 rounded-2xl bg-white border-2 border-[#0d9488]/30 shadow-2xs hover:border-[#0d9488] transition-all flex flex-col justify-between space-y-3 relative"
                            >
                                <span className="absolute top-3 right-3 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#0d9488]/10 text-[#0f766e]">
                                    Package Plan
                                </span>
                                <div className="space-y-2 pr-16">
                                    <h3 className="text-base font-bold text-[#122a50]">{pkg.name}</h3>
                                    <p className="text-xs text-slate-600 leading-relaxed">{pkg.description}</p>
                                </div>
                                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                                    <span className="font-extrabold text-[#122a50]">{pkg.price}</span>
                                    <span className="text-slate-400 font-mono text-[11px]">{pkg.sessions_count} Visits</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* 4. Verified Attending Dentists */}
            <section id="dentists" className="py-16 sm:py-24 border-b border-slate-200/70 bg-white">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
                    <div className="max-w-3xl space-y-2">
                        <div className="text-xs font-bold uppercase tracking-wider text-[#0d9488]">Medical Excellence</div>
                        <h2 className="text-2xl sm:text-4xl font-extrabold text-[#122a50] tracking-tight">
                            Meet Our Attending Dentists.
                        </h2>
                        <p className="text-sm text-slate-600">
                            Every practicing clinician at {clinic.name} is licensed by the Professional Regulation Commission (PRC) with validated credentials and clinical competencies.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {dentists.map((doc) => (
                            <div
                                key={doc.id}
                                className="p-6 rounded-2xl bg-[#F8F7F4]/60 border border-slate-200/90 shadow-2xs space-y-4"
                            >
                                <div className="flex items-center gap-3.5">
                                    <div className="w-12 h-12 rounded-xl bg-[#122a50] text-[#c5a059] font-black text-sm flex items-center justify-center shadow-2xs">
                                        {getInitials(doc.name)}
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-bold text-[#122a50]">{doc.name}</h3>
                                        <div className="text-xs text-[#0d9488] font-medium">{doc.specialization}</div>
                                        <span className="inline-block mt-0.5 text-[10px] font-mono px-1.5 py-0.2 rounded bg-white border border-slate-200 text-slate-500">
                                            {doc.prc_license_number}
                                        </span>
                                    </div>
                                </div>
                                <p className="text-xs text-slate-600 leading-relaxed">{doc.bio}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* 5. Online Patient Booking & Appointment Request Engine */}
            <section id="book" className="py-16 sm:py-24 border-b border-slate-200/70 bg-[#F8F7F4]">
                <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
                    <div className="text-center space-y-2">
                        <div className="text-xs font-bold uppercase tracking-wider text-[#0d9488]">Direct Online Ingress</div>
                        <h2 className="text-2xl sm:text-4xl font-extrabold text-[#122a50] tracking-tight">
                            Book an Appointment at {clinic.name}
                        </h2>
                        <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto">
                            Select your preferred branch, attending dentist, and timeslot. Our front-desk reception coordinator will review and confirm your visit.
                        </p>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 sm:p-10 space-y-6">
                        {bookingResult?.success ? (
                            <div className="p-6 sm:p-8 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-center space-y-4">
                                <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-2xs">
                                    <CheckCircle2 className="w-8 h-8" />
                                </div>
                                <div className="space-y-1">
                                    <span className="text-xs font-mono font-bold text-emerald-800 bg-emerald-200/60 px-2.5 py-0.5 rounded-full">
                                        Ref: {bookingResult.reference}
                                    </span>
                                    <h3 className="text-xl font-bold text-emerald-950">Appointment Request Received</h3>
                                    <p className="text-xs text-emerald-800 max-w-md mx-auto leading-relaxed">
                                        {bookingResult.message}
                                    </p>
                                </div>

                                {bookingResult.appointment && (
                                    <div className="p-4 rounded-xl bg-white border border-emerald-200/80 max-w-sm mx-auto text-xs text-left text-slate-700 space-y-1.5">
                                        <div className="font-semibold text-[#122a50]">Appointment Summary:</div>
                                        <div><strong>Practice:</strong> {bookingResult.appointment.clinic}</div>
                                        <div><strong>Branch:</strong> {bookingResult.appointment.branch}</div>
                                        <div><strong>Date:</strong> {bookingResult.appointment.date}</div>
                                        <div><strong>Preferred Time:</strong> {bookingResult.appointment.time}</div>
                                    </div>
                                )}

                                <button
                                    type="button"
                                    onClick={() => setBookingResult(null)}
                                    className="px-5 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 shadow-2xs"
                                >
                                    Book Another Visit
                                </button>
                            </div>
                        ) : (
                            <form onSubmit={handleBookingSubmit} className="space-y-5 text-xs">
                                {bookingError && (
                                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium flex items-start gap-2">
                                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                                        <span>{bookingError}</span>
                                    </div>
                                )}

                                {/* Location & Specialist Selection */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor="booking-branch-select" className="block font-bold text-slate-700 mb-1.5">Select Clinic Branch *</label>
                                        <select
                                            id="booking-branch-select"
                                            required
                                            value={bookingBranchId}
                                            onChange={(e) => setBookingBranchId(Number(e.target.value))}
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white"
                                        >
                                            {branches.map((b) => (
                                                <option key={b.id} value={b.id}>
                                                    {b.name} ({b.address})
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label htmlFor="booking-dentist-select" className="block font-bold text-slate-700 mb-1.5">Preferred Attending Dentist</label>
                                        <select
                                            id="booking-dentist-select"
                                            value={bookingDentistId}
                                            onChange={(e) => setBookingDentistId(e.target.value === '' ? '' : Number(e.target.value))}
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white"
                                        >
                                            <option value="">Any Available Specialist</option>
                                            {dentists.map((d) => (
                                                <option key={d.id} value={d.id}>
                                                    {d.name} — {d.specialization}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {/* Service Selection */}
                                <div>
                                    <label htmlFor="booking-service-select" className="block font-bold text-slate-700 mb-1.5">Select Service or Treatment (Optional)</label>
                                    <select
                                        id="booking-service-select"
                                        value={bookingProcedureId}
                                        onChange={(e) => setBookingProcedureId(e.target.value === '' ? '' : Number(e.target.value))}
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white"
                                    >
                                        <option value="">General Consultation & Oral Checkup</option>
                                        {services.map((s) => (
                                            <option key={s.id} value={s.id}>
                                                {s.name} ({s.price})
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {/* Patient Demographics */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor="booking-first-name" className="block font-bold text-slate-700 mb-1.5">First Name *</label>
                                        <input
                                            id="booking-first-name"
                                            type="text"
                                            required
                                            value={firstName}
                                            onChange={(e) => setFirstName(e.target.value)}
                                            placeholder="Maria"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="booking-last-name" className="block font-bold text-slate-700 mb-1.5">Last Name *</label>
                                        <input
                                            id="booking-last-name"
                                            type="text"
                                            required
                                            value={lastName}
                                            onChange={(e) => setLastName(e.target.value)}
                                            placeholder="Santos"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor="booking-email" className="block font-bold text-slate-700 mb-1.5">Email Address *</label>
                                        <input
                                            id="booking-email"
                                            type="email"
                                            required
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            placeholder="patient@example.com"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="booking-phone" className="block font-bold text-slate-700 mb-1.5">Mobile Contact Number *</label>
                                        <input
                                            id="booking-phone"
                                            type="tel"
                                            required
                                            value={phone}
                                            onChange={(e) => setPhone(e.target.value)}
                                            placeholder="+63 917 123 4567"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white"
                                        />
                                    </div>
                                </div>

                                {/* Appointment Day & Timeslot */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor="booking-appointment-day" className="block font-bold text-slate-700 mb-1.5">Preferred Date *</label>
                                        <input
                                            id="booking-appointment-day"
                                            type="date"
                                            required
                                            min={new Date().toISOString().split('T')[0]}
                                            value={appointmentDay}
                                            onChange={(e) => setAppointmentDay(e.target.value)}
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white font-mono"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="booking-preferred-time" className="block font-bold text-slate-700 mb-1.5">Preferred Time Window</label>
                                        <select
                                            id="booking-preferred-time"
                                            value={preferredTime}
                                            onChange={(e) => setPreferredTime(e.target.value)}
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white font-mono"
                                        >
                                            <option value="09:00">09:00 AM – Morning</option>
                                            <option value="10:30">10:30 AM – Morning</option>
                                            <option value="13:30">01:30 PM – Afternoon</option>
                                            <option value="15:00">03:00 PM – Afternoon</option>
                                            <option value="16:30">04:30 PM – Late Afternoon</option>
                                        </select>
                                    </div>
                                </div>

                                <div>
                                    <label htmlFor="booking-chief-complaint" className="block font-bold text-slate-700 mb-1.5">Reason for Visit / Chief Complaint</label>
                                    <textarea
                                        id="booking-chief-complaint"
                                        rows={2}
                                        value={chiefComplaint}
                                        onChange={(e) => setChiefComplaint(e.target.value)}
                                        placeholder="Routine prophylaxis cleaning, tooth sensitivity on lower molar, or aesthetic consultation..."
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-800 text-xs focus:ring-2 focus:ring-[#0d9488] focus:outline-none bg-white"
                                    />
                                </div>

                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="w-full py-3.5 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1b3a6b] transition-all shadow-xs disabled:opacity-50 active:scale-98"
                                >
                                    {isSubmitting ? 'Submitting Appointment Request...' : 'Confirm Appointment Request'}
                                </button>
                            </form>
                        )}
                    </div>
                </div>
            </section>

            {/* 6. Clinic Footer */}
            <footer className="bg-white border-t border-slate-200/90 py-10 px-4 sm:px-6 lg:px-8 text-xs text-slate-500">
                <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        {clinic.logo_url ? (
                            <img src={clinic.logo_url} alt={clinic.name} className="h-7 w-7 object-contain rounded-lg border border-slate-200 p-0.5" />
                        ) : (
                            <div className="h-7 w-7 rounded-lg bg-[#122a50] text-[#c5a059] flex items-center justify-center font-bold text-xs">
                                {getInitials(clinic.name)}
                            </div>
                        )}
                        <span>&copy; {new Date().getFullYear()} {clinic.name}. All clinical rights reserved.</span>
                    </div>

                    <div className="flex items-center gap-4 text-[11px] text-slate-400">
                        <a href={corporateHomeUrl} className="hover:text-slate-700 transition-colors">
                            Powered by DENTRA
                        </a>
                        <span>•</span>
                        <a href={appLoginUrl} className="hover:text-slate-700 transition-colors">
                            Staff Portal
                        </a>
                    </div>
                </div>
            </footer>
        </div>
    );
}
