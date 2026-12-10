import { useState, useEffect } from 'react';
import { useConfig } from '../context/ConfigContext';
import { API_BASE_URL as API_URL, getImageUrl } from '../config';

const Admissions = () => {
    const { config, loading } = useConfig();
    const [pin, setPin] = useState('');
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [error, setError] = useState('');
    const [validating, setValidating] = useState(false);

    const [candidate, setCandidate] = useState(null);

    useEffect(() => {
        const auth = sessionStorage.getItem('admission_auth');
        const storedCandidate = sessionStorage.getItem('admission_candidate');

        if (auth === 'true') {
            if (storedCandidate) {
                try {
                    setCandidate(JSON.parse(storedCandidate));
                    setIsAuthenticated(true);
                } catch (e) {
                    console.error("Error parsing candidate info", e);
                    // Corrupt data, force logout
                    sessionStorage.removeItem('admission_auth');
                    sessionStorage.removeItem('admission_candidate');
                    setIsAuthenticated(false);
                }
            } else {
                // Stale session (authenticated but no candidate info), force logout to get fresh data
                sessionStorage.removeItem('admission_auth');
                setIsAuthenticated(false);
            }
        }
    }, []);

    const handleLogout = () => {
        sessionStorage.removeItem('admission_auth');
        sessionStorage.removeItem('admission_candidate');
        setIsAuthenticated(false);
        setCandidate(null);
        setPin('');
    };

    const handlePinSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setValidating(true);
        try {
            const res = await fetch(`${API_URL}/api/admission-pins/validate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code: pin.trim() })
            });
            const data = await res.json();
            if (data.success) {
                setIsAuthenticated(true);
                // Store auth and candidate details
                sessionStorage.setItem('admission_auth', 'true');
                if (data.pin) {
                    sessionStorage.setItem('admission_candidate', JSON.stringify(data.pin));
                    setCandidate(data.pin); // Update state immediately
                }
            } else {
                setError(data.message || 'Invalid PIN');
            }
        } catch (err) {
            setError('Connection error. Please try again.');
        } finally {
            setValidating(false);
        }
    };

    if (loading || !config) return <div className="container" style={{ padding: '60px' }}>Loading...</div>;

    const schoolConfig = config;

    const handlePrint = () => {
        window.print();
    };

    return (
        <div className="container" style={{ padding: '60px 20px' }}>
            {!isAuthenticated ? (
                <div style={styles.pinGate}>
                    <div style={styles.pinCard}>
                        <h2 style={{ textAlign: 'center', marginBottom: '20px' }}>Admission Access</h2>
                        <p style={{ textAlign: 'center', color: '#666', marginBottom: '25px' }}>
                            Please enter your assigned 6-digit PIN to access and download the admission form.
                        </p>
                        <form onSubmit={handlePinSubmit}>
                            <input
                                type="text"
                                placeholder="Enter 6-digit PIN"
                                value={pin}
                                onChange={(e) => setPin(e.target.value)}
                                style={styles.pinInput}
                                maxLength="6"
                                required
                            />
                            {error && <p style={styles.error}>{error}</p>}
                            <button
                                type="submit"
                                className="btn btn-primary"
                                style={{ width: '100%', marginTop: '15px' }}
                                disabled={validating}
                            >
                                {validating ? 'Validating...' : 'Access Form'}
                            </button>
                        </form>
                    </div>
                </div>
            ) : (
                <>
                    <div className="no-print">
                        <h1 className="section-title">Admissions</h1>

                        <div style={styles.content}>
                            <section style={styles.card}>
                                <h2>Why Choose Us?</h2>
                                <p>We provide a nurturing environment that fosters academic excellence and moral uprightness.</p>
                            </section>

                            <section style={{ marginTop: '30px' }}>
                                <h2>Admission Requirements</h2>
                                <h3>SSS 1</h3>
                                <ul style={styles.list}>
                                    {schoolConfig.admissions.requirements.sss1.map((req, index) => (
                                        <li key={index}>{req}</li>
                                    ))}
                                </ul>
                            </section>

                            <section style={{ marginTop: '30px' }}>
                                <h2>Application Procedure</h2>
                                <ol style={{ marginLeft: '20px', lineHeight: '2' }}>
                                    {schoolConfig.admissions.procedure.map((step, index) => (
                                        <li key={index}>{step}</li>
                                    ))}
                                </ol>
                            </section>

                            <div style={{ marginTop: '40px', textAlign: 'center' }}>
                                <button onClick={handlePrint} className="btn btn-primary">
                                    🖨️ Print / Download Admission Form
                                </button>
                                <div style={{ marginTop: '15px' }}>
                                    <button
                                        onClick={handleLogout}
                                        style={{
                                            background: 'none',
                                            border: 'none',
                                            color: '#d32f2f',
                                            textDecoration: 'underline',
                                            cursor: 'pointer',
                                            fontSize: '0.9rem'
                                        }}
                                    >
                                        Log Out / Enter Different PIN
                                    </button>
                                </div>
                                <p style={{ fontSize: '0.8rem', color: '#666', marginTop: '10px' }}>
                                    Click to open the professional form for printing or saving as PDF.
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Hidden Printable Form */}
                    <div id="printable-form" style={styles.printOnly}>
                        <div style={styles.formBorder}>
                            {/* Header */}
                            <div style={styles.formHeader}>
                                {schoolConfig.images.logo && <img src={getImageUrl(schoolConfig.images.logo)} alt="Logo" style={styles.formLogo} />}
                                <div style={{ textAlign: 'center', flex: 1 }}>
                                    <h1 style={styles.schoolName}>{schoolConfig.fullName}</h1>
                                    <p style={styles.motto}>{schoolConfig.motto}</p>
                                    <p style={styles.contact}>{schoolConfig.contact.address}</p>
                                    <p style={styles.contact}>{schoolConfig.contact.phone} | {schoolConfig.contact.email}</p>

                                    {/* Watermark/Official Details */}
                                    {candidate && (
                                        <div style={{
                                            marginTop: '10px',
                                            padding: '8px',
                                            border: '2px solid #004d40',
                                            borderRadius: '4px',
                                            display: 'inline-block',
                                            backgroundColor: '#e0f2f1',
                                            WebkitPrintColorAdjust: 'exact',
                                            printColorAdjust: 'exact'
                                        }}>
                                            <p style={{ margin: 0, fontWeight: 'bold', fontSize: '1rem', color: '#004d40' }}>
                                                Official Admission Form for: {candidate.candidateName || 'N/A'}
                                            </p>
                                            <p style={{ margin: 0, fontSize: '0.9rem', color: '#000' }}>
                                                PF Number (PIN): {candidate.code}
                                            </p>
                                        </div>
                                    )}
                                </div>
                                <div style={styles.passportBox}>AFFIX PASSPORT PHOTOGRAPH HERE</div>
                            </div>

                            <h2 style={styles.formTitle}>ADMISSION APPLICATION FORM</h2>

                            <div style={styles.formSection}>
                                <h3 style={styles.sectionHeading}>STUDENT BIO-DATA</h3>
                                <div style={styles.grid}>
                                    <div style={styles.field}>SURNAME: <span style={styles.line}></span></div>
                                    <div style={styles.field}>OTHER NAMES: <span style={styles.line}></span></div>
                                    <div style={styles.field}>DATE OF BIRTH: <span style={styles.line}></span></div>
                                    <div style={styles.field}>GENDER: <span style={styles.line}></span></div>
                                    <div style={styles.field}>STATE OF ORIGIN: <span style={styles.line}></span></div>
                                    <div style={styles.field}>L.G.A: <span style={styles.line}></span></div>
                                    <div style={styles.field}>RELIGION: <span style={styles.line}></span></div>
                                    <div style={styles.field}>BLOOD GROUP: <span style={styles.line}></span></div>
                                </div>
                            </div>

                            <div style={styles.formSection}>
                                <h3 style={styles.sectionHeading}>ACADEMIC HISTORY</h3>
                                <div style={styles.field}>PREVIOUS SCHOOL ATTENDED: <span style={styles.line}></span></div>
                                <div style={{ ...styles.field, marginTop: '10px' }}>CLASS APPLIED FOR: <span style={styles.line}></span></div>
                            </div>

                            <div style={styles.formSection}>
                                <h3 style={styles.sectionHeading}>PARENT / GUARDIAN INFORMATION</h3>
                                <div style={styles.grid}>
                                    <div style={styles.field}>NAME: <span style={styles.line}></span></div>
                                    <div style={styles.field}>RELATIONSHIP: <span style={styles.line}></span></div>
                                    <div style={styles.field}>OCCUPATION: <span style={styles.line}></span></div>
                                    <div style={styles.field}>PHONE NUMBER: <span style={styles.line}></span></div>
                                </div>
                                <div style={{ ...styles.field, marginTop: '10px' }}>RESIDENTIAL ADDRESS: <span style={styles.line}></span></div>
                            </div>

                            <div style={styles.formSection}>
                                <h3 style={styles.sectionHeading}>DECLARATION</h3>
                                <p style={{ fontSize: '0.9rem' }}>
                                    I hereby certify that the information provided above is true and correct to the best of my knowledge.
                                    I agree to abide by the rules and regulations of {schoolConfig.name}.
                                </p>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '30px' }}>
                                    <div style={{ width: '200px' }}>
                                        <div style={{ borderBottom: '1px solid black', height: '30px' }}></div>
                                        <p style={{ textAlign: 'center', fontSize: '0.8rem' }}>Parent's Signature & Date</p>
                                    </div>
                                    <div style={{ width: '200px' }}>
                                        <div style={{ borderBottom: '1px solid black', height: '30px' }}></div>
                                        <p style={{ textAlign: 'center', fontSize: '0.8rem' }}>Principal's Signature & Date</p>
                                    </div>
                                </div>
                            </div>

                            <div style={{ marginTop: '20px', fontSize: '0.7rem', color: '#555', textAlign: 'center', borderTop: '1px dashed #ccc', paddingTop: '10px' }}>
                                FOR OFFICE USE ONLY: Form No: ___________ | Date Received: ___________ | Processed By: ___________
                            </div>
                        </div>
                    </div>
                </>
            )}

            <style>
                {`
                @media screen {
                    #printable-form { display: none; }
                }
                @media print {
                    body * { visibility: hidden; }
                    #printable-form, #printable-form * { visibility: visible; }
                    #printable-form {
                        display: block !important;
                        position: absolute;
                        left: 0;
                        top: 0;
                        width: 100%;
                    }
                    .no-print { display: none !important; }
                    @page { size: A4; margin: 5mm; }
                }
                `}
            </style>
        </div>
    );
};

const styles = {
    content: {
        maxWidth: '800px',
        margin: '0 auto',
        backgroundColor: 'white',
        padding: '40px',
        borderRadius: '8px',
        boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
    },
    list: {
        listStyleType: 'square',
        paddingLeft: '20px',
        marginTop: '10px',
    },
    card: {
        backgroundColor: '#f9f9f9',
        padding: '20px',
        borderLeft: '4px solid var(--primary-color)',
    },
    // Print Styles
    printOnly: {
        fontFamily: 'serif',
        color: 'black',
        backgroundColor: 'white',
    },
    formBorder: {
        border: '2px solid black',
        padding: '15px', // Reduced from 20px
        minHeight: '260mm', // Adjusted height
    },
    formHeader: {
        display: 'flex',
        alignItems: 'center',
        borderBottom: '2px solid black',
        paddingBottom: '10px', // Reduced from 15px
        marginBottom: '10px', // Reduced from 15px
    },
    formLogo: {
        width: '80px', // Reduced from 100px
        height: '80px', // Reduced from 100px
        objectFit: 'contain',
    },
    schoolName: {
        fontSize: '1.4rem', // Reduced from 1.6rem
        margin: '0',
        color: '#004d40',
        textTransform: 'uppercase',
        lineHeight: '1.1',
    },
    motto: {
        fontSize: '0.9rem', // Reduced from 1rem
        fontStyle: 'italic',
        margin: '2px 0',
    },
    contact: {
        fontSize: '0.75rem', // Reduced from 0.85rem
        margin: '1px 0',
    },
    passportBox: {
        width: '100px', // Reduced from 120px
        height: '110px', // Reduced from 130px
        border: '1px solid black',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        fontSize: '0.6rem',
        padding: '5px',
        marginLeft: '10px',
    },
    formTitle: {
        textAlign: 'center',
        textDecoration: 'underline',
        fontSize: '1.2rem', // Reduced from 1.4rem
        margin: '10px 0', // Reduced from 15px
        fontWeight: 'bold',
    },
    formSection: {
        marginBottom: '12px', // Reduced from 20px
    },
    sectionHeading: {
        backgroundColor: '#f0f0f0',
        padding: '3px 8px', // Reduced from 5px 10px
        fontSize: '0.9rem', // Reduced from 1rem
        border: '1px solid black',
        marginBottom: '8px', // Reduced from 10px
        fontWeight: 'bold',
        WebkitPrintColorAdjust: 'exact', // Ensure generic headers verify print
        printColorAdjust: 'exact'
    },
    grid: {
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: '10px', // Reduced from 15px
    },
    field: {
        fontSize: '0.85rem', // Reduced from 0.95rem
        fontWeight: 'bold',
        display: 'flex',
        alignItems: 'flex-end',
        marginBottom: '4px', // Added tight margin
    },
    line: {
        flex: 1,
        borderBottom: '1px dotted black',
        marginLeft: '5px', // Reduced from 10px
        height: '1rem', // Reduced from 1.2rem
        minWidth: '50px',
    }
};

export default Admissions;
