import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import { useConfig } from '../context/ConfigContext';
import { API_BASE_URL, getImageUrl } from '../config';

const StudentPortal = () => {
    const [regNumber, setRegNumber] = useState('');
    const [password, setPassword] = useState('');
    const [student, setStudent] = useState(null);
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    // Dashboard Data
    const [assignments, setAssignments] = useState([]);
    const [exams, setExams] = useState([]);
    const [submissions, setSubmissions] = useState([]);
    const [videoLessons, setVideoLessons] = useState([]);
    const [selectedCategory, setSelectedCategory] = useState('All');
    const [view, setView] = useState('dashboard'); // 'dashboard', 'assignments', 'exams', 'exam', 'video-lessons'
    const [activeExam, setActiveExam] = useState(null);
    const [examAnswers, setExamAnswers] = useState({});
    const [timeLeft, setTimeLeft] = useState(0);
    const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
    const [assignmentAnswers, setAssignmentAnswers] = useState({});
    const [selectedTerm, setSelectedTerm] = useState('1st Term');
    const [selectedSession, setSelectedSession] = useState('2026/2027');
    const [activeResult, setActiveResult] = useState(null);
    const { config } = useConfig();

    const handleAssignmentSubmit = async (a) => {
        const answerText = assignmentAnswers[a.id];
        if (!answerText || answerText.trim() === "") return alert("Please type an answer.");

        try {
            const res = await fetch(`${API_BASE_URL}/api/submissions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    studentReg: student.regNumber,
                    type: 'assignment',
                    referenceId: a.id,
                    content: answerText
                })
            });
            const data = await res.json();
            if (data.success) {
                alert("Assignment Submitted!");
                setAssignmentAnswers(prev => ({ ...prev, [a.id]: '' }));
                fetchDashboardData();
            }
        } catch (err) {
            alert("Error submitting assignment.");
        }
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');

        try {
            const response = await fetch(`${API_BASE_URL}/api/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ regNumber, password }),
            });

            const data = await response.json();
            if (data.success) {
                setStudent(data.student);
                const termData = data.student.termlyResults?.find(tr => tr.term === selectedTerm && tr.session === selectedSession);
                if (termData) {
                    setActiveResult(termData);
                } else if (selectedTerm === '1st Term' && selectedSession === '2025/2026') {
                    setActiveResult({ results: data.student.results || [], position: data.student.position || 'N/A' });
                } else {
                    setActiveResult({ results: [], position: 'N/A' });
                }
            } else {
                setError(data.message || 'Login failed');
            }
        } catch (err) {
            setError('Connection error. Please ensure the backend is running.');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        if (student) {
            fetchDashboardData();
        }
    }, [student]);

    useEffect(() => {
        if (student) {
            const termData = student.termlyResults?.find(tr => tr.term === selectedTerm && tr.session === selectedSession);
            if (termData) {
                setActiveResult(termData);
            } else if (selectedTerm === '1st Term' && selectedSession === '2025/2026') {
                setActiveResult({ results: student.results || [], position: student.position || 'N/A' });
            } else {
                setActiveResult({ results: [], position: 'N/A' });
            }
        }
    }, [selectedTerm, selectedSession, student]);

    const fetchDashboardData = async () => {
        try {
            const [aRes, eRes, sRes, vRes] = await Promise.all([
                fetch(`${API_BASE_URL}/api/assignments?studentClass=${encodeURIComponent(student.class)}`),
                fetch(`${API_BASE_URL}/api/cbt?studentClass=${encodeURIComponent(student.class)}`),
                fetch(`${API_BASE_URL}/api/submissions/${encodeURIComponent(student.regNumber)}`),
                fetch(`${API_BASE_URL}/api/video-lessons`)
            ]);

            const [aData, eData, sData, vData] = await Promise.all([
                aRes.json(),
                eRes.json(),
                sRes.json(),
                vRes.json()
            ]);

            setAssignments(Array.isArray(aData) ? aData : []);
            setExams(Array.isArray(eData) ? eData : []);
            setSubmissions(Array.isArray(sData) ? sData : []);
            setVideoLessons(Array.isArray(vData) ? vData : []);
        } catch (err) {
            console.error("Error fetching portal data:", err);
        }
    };

    const handleLogout = () => {
        setStudent(null);
        setRegNumber('');
        setPassword('');
        setView('dashboard');
    };

    const startExam = (exam) => {
        setActiveExam(exam);
        setExamAnswers({});
        setCurrentQuestionIdx(0);
        setTimeLeft(exam.timeLimit * 60);
        setView('exam');
    };

    useEffect(() => {
        if (view === 'exam' && timeLeft > 0) {
            const timer = setInterval(() => setTimeLeft(prev => prev - 1), 1000);
            return () => clearInterval(timer);
        } else if (view === 'exam' && timeLeft === 0) {
            submitExam();
        }
    }, [view, timeLeft]);

    const submitExam = async () => {
        let score = 0;
        activeExam.questions.forEach((q, idx) => {
            if (examAnswers[idx] === q.correct) score++;
        });

        try {
            const res = await fetch(`${API_BASE_URL}/api/submissions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    studentReg: student.regNumber,
                    type: 'cbt',
                    referenceId: activeExam.id,
                    content: examAnswers,
                    score,
                    total: activeExam.questions.length
                })
            });
            if ((await res.json()).success) {
                alert(`Exam Submitted! Your Score: ${score}/${activeExam.questions.length}`);
                setView('dashboard');
                fetchDashboardData();
            }
        } catch (err) {
            alert("Error submitting exam.");
        }
    };

    const getEmbedUrl = (url) => {
        const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
        const match = url.match(regExp);
        return (match && match[2].length === 11) ? `https://www.youtube.com/embed/${match[2]}` : null;
    };

    const filteredVideos = selectedCategory === 'All'
        ? videoLessons
        : videoLessons.filter(video => video.category === selectedCategory);

    const videoCategories = ['All', 'Science', 'Arts', 'Commercial', 'General'];

    const getRemark = (grade) => {
        const g = grade?.toUpperCase();
        if (g === 'A') return 'EXCELLENT';
        if (['B2', 'B3'].includes(g)) return 'VERY GOOD';
        if (['C4', 'C5', 'C6'].includes(g)) return 'GOOD';
        if (['D7', 'E8'].includes(g)) return 'PASS';
        if (g === 'F9') return 'FAIL';
        return 'GOOD';
    };

    if (student) {
        return (
            <div className="container" style={{ padding: '60px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px' }} className="no-print">
                    <div>
                        <h1 className="section-title" style={{ margin: 0 }}>Student Portal</h1>
                        <p>Welcome back, <strong>{student.name}</strong> ({student.class})</p>
                    </div>
                    <div>
                        {view !== 'dashboard' && <button onClick={() => setView('dashboard')} className="btn" style={{ marginRight: '10px' }}>Dashboard</button>}
                        <button onClick={handleLogout} className="btn" style={{ backgroundColor: '#dc3545', color: 'white' }}>Logout</button>
                    </div>
                </div>

                {view === 'dashboard' && (
                    <>
                        <div style={styles.dashboardGrid} className="no-print">
                            <div style={styles.card}>
                                <h3>Academic Profile</h3>
                                <p><strong>Reg Number:</strong> {student.regNumber}</p>
                                <p><strong>Current Class:</strong> {student.class}</p>
                                <p><strong>Status:</strong> <span style={{ color: 'green' }}>Active</span></p>
                            </div>

                            <div style={styles.card}>
                                <h3>Quick Stats</h3>
                                <div style={{ display: 'flex', gap: '20px', textAlign: 'center' }}>
                                    <div style={{ flex: 1 }}>
                                        <h2 style={{ margin: 0, color: 'var(--primary-color)' }}>{assignments.length}</h2>
                                        <small>Assignments</small>
                                    </div>
                                    <div style={{ flex: 1 }}>
                                        <h2 style={{ margin: 0, color: 'var(--primary-color)' }}>{exams.length}</h2>
                                        <small>CBT Exams</small>
                                    </div>
                                    <div style={{ flex: 1 }}>
                                        <h2 style={{ margin: 0, color: 'var(--primary-color)' }}>{videoLessons.length}</h2>
                                        <small>Videos</small>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', marginTop: '40px' }} className="no-print grid-responsive">
                            <div style={styles.actionCard}>
                                <h3 style={{ color: 'var(--primary-color)' }}>Assignments</h3>
                                {assignments.length === 0 ? <p>No pending assignments.</p> : (
                                    <ul style={{ textAlign: 'left', margin: '15px 0' }}>
                                        {assignments.slice(0, 2).map(a => (
                                            <li key={a.id} style={{ marginBottom: '10px' }}>
                                                <strong>{a.subject}:</strong> {a.title}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                <button className="btn btn-primary" onClick={() => setView('assignments')}>View All</button>
                            </div>

                            <div style={styles.actionCard}>
                                <h3 style={{ color: 'var(--primary-color)' }}>CBT Exams</h3>
                                {exams.length === 0 ? <p>No active exams.</p> : (
                                    <div style={{ textAlign: 'left', margin: '15px 0' }}>
                                        {exams.slice(0, 2).map(e => {
                                            const taken = submissions.some(s => s.type === 'cbt' && s.referenceId === e.id);
                                            return (
                                                <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px', padding: '5px', background: '#fff', borderRadius: '5px' }}>
                                                    <div style={{ fontSize: '0.9rem' }}>
                                                        <strong>{e.title}</strong>
                                                    </div>
                                                    {taken ? <span style={{ color: 'green', fontSize: '0.8rem' }}>✓ Taken</span> :
                                                        <button className="btn" style={{ backgroundColor: '#28a745', color: '#fff', padding: '2px 8px', fontSize: '0.8rem' }} onClick={() => startExam(e)}>Start</button>
                                                    }
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                                <button className="btn btn-primary" onClick={() => setView('exams')}>View All</button>
                            </div>

                            <div style={styles.actionCard}>
                                <h3 style={{ color: 'var(--primary-color)' }}>Video Lessons</h3>
                                <p>{videoLessons.length} available lessons</p>
                                <div style={{ margin: '15px 0' }}>
                                    <small>Access recorded tutorials and study materials.</small>
                                </div>
                                <button className="btn btn-primary" onClick={() => setView('video-lessons')}>Watch Now</button>
                            </div>
                        </div>

                        <div style={{ marginTop: '40px' }}>
                             <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '20px' }} className="no-print flex-responsive">
                                <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                                    <h3>Academic Results</h3>
                                    <div style={{ display: 'flex', gap: '10px' }}>
                                        <select 
                                            value={selectedTerm} 
                                            onChange={(e) => setSelectedTerm(e.target.value)}
                                            style={{ ...styles.input, width: '130px', padding: '8px' }}
                                        >
                                            <option value="1st Term">1st Term</option>
                                            <option value="2nd Term">2nd Term</option>
                                            <option value="3rd Term">3rd Term</option>
                                        </select>
                                        <select 
                                            value={selectedSession} 
                                            onChange={(e) => setSelectedSession(e.target.value)}
                                            style={{ ...styles.input, width: '130px', padding: '8px' }}
                                        >
                                            <option value="2024/2025">2024/2025</option>
                                            <option value="2025/2026">2025/2026</option>
                                            <option value="2026/2027">2026/2027</option>
                                            <option value="2027/2028">2027/2028</option>
                                        </select>
                                    </div>
                                </div>
                                <button
                                    className="btn btn-primary"
                                    onClick={() => window.print()}
                                    style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                                >
                                    <span>Print Report Card</span>
                                </button>
                            </div>

                            {/* Professional Result Sheet Section */}
                            <div id="printable-result" style={styles.resultSheet}>
                                {/* Header Section */}
                                <div style={styles.resultHeader}>
                                    {config.images?.logo && (
                                        <img src={getImageUrl(config.images.logo)} alt="Logo" style={styles.resultLogo} />
                                    )}
                                    <div style={styles.schoolInfo}>
                                        <h2 style={styles.schoolName}>{config.fullName || config.name}</h2>
                                        <p style={styles.schoolMotto}><em>"{config.motto}"</em></p>
                                        <p style={styles.schoolContact}>
                                            {config.contact?.address} | Tel: {config.contact?.phone}
                                        </p>
                                        <p style={styles.schoolContact}>{config.contact?.email}</p>
                                    </div>
                                </div>

                                <div style={styles.reportTitle}>
                                    STUDENT ACADEMIC PROGRESS REPORT
                                </div>

                                {/* Student Details Section */}
                                <div style={styles.studentDetailsGrid}>                                     <div style={styles.detailItem}><strong>NAME:</strong> {student.name}</div>
                                    <div style={styles.detailItem}><strong>REG NO:</strong> {student.regNumber}</div>
                                    <div style={styles.detailItem}><strong>CLASS:</strong> {student.class}</div>
                                    <div style={styles.detailItem}><strong>TERM:</strong> {selectedTerm}</div>
                                    <div style={styles.detailItem}><strong>SESSION:</strong> {selectedSession}</div>
                                    <div style={styles.detailItem}><strong>CLASS POSITION:</strong> {activeResult?.position || 'N/A'}</div>

                                </div>

                                {/* Results Table */}
                                {!activeResult?.results || activeResult.results.length === 0 ? (
                                    <div style={{ padding: '30px', textAlign: 'center', backgroundColor: '#f8f9fa', borderRadius: '8px', border: '1px dashed #ccc', margin: '20px 0' }}>
                                        <p style={{ margin: 0, color: '#666', fontStyle: 'italic' }}>No results recorded for this term/session.</p>
                                    </div>
                                ) : (
                                    <table style={styles.resultTable}>
                                        <thead>
                                            <tr>
                                                <th style={styles.rth}>SUBJECT</th>
                                                <th style={styles.rth}>TOTAL (100)</th>
                                                <th style={styles.rth}>GRADE</th>
                                                <th style={styles.rth}>REMARKS</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {activeResult.results.map((result, index) => (
                                                <tr key={index}>
                                                    <td style={styles.rtd}><strong>{result.subject}</strong></td>
                                                    <td style={styles.rtd}>{result.score}</td>
                                                    <td style={styles.rtd}>{result.grade}</td>
                                                    <td style={styles.rtd}>{getRemark(result.grade)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot>
                                            <tr style={{ background: '#f8f9fa' }}>
                                                <td style={styles.rtd}><strong>TOTAL SCORE:</strong></td>
                                                <td style={styles.rtd}><strong>{activeResult.results.reduce((sum, r) => sum + r.score, 0)}</strong></td>
                                                <td colSpan="2" style={styles.rtd}></td>
                                            </tr>
                                            <tr style={{ background: '#f8f9fa' }}>
                                                <td style={styles.rtd}><strong>AVERAGE:</strong></td>
                                                <td style={styles.rtd}><strong>{(activeResult.results.reduce((sum, r) => sum + r.score, 0) / (activeResult.results.length || 1)).toFixed(2)}%</strong></td>
                                                <td colSpan="2" style={styles.rtd}></td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                )}

                                {/* QR Code Authentication Section */}
                                <div style={{ marginTop: '30px', textAlign: 'center' }}>
                                    <div style={{ marginBottom: '10px', fontSize: '0.9rem', color: '#555' }}>
                                        <strong>Scan to Verify Authenticity</strong>
                                    </div>
                                     <QRCodeSVG
                                        value={`${window.location.origin}/verify?reg=${encodeURIComponent(student.regNumber)}&term=${encodeURIComponent(selectedTerm)}&session=${encodeURIComponent(selectedSession)}`}
                                        size={100}
                                        level="H"
                                        includeMargin={false}
                                    />
                                    <div style={{ marginTop: '10px', fontSize: '0.8rem', color: '#777' }}>
                                        This is a computer-generated document. No signature is required.
                                    </div>
                                </div>
                            </div>
                        </div>
                    </>
                )}

                {view === 'exams' && (
                    <div style={styles.card}>
                        <h2>Computer Based Tests (CBT)</h2>
                        {exams.length === 0 ? <p>No exams available at the moment.</p> : (
                            <div style={{ marginTop: '20px' }}>
                                {exams.map(e => {
                                    const taken = submissions.some(s => s.type === 'cbt' && s.referenceId === e.id);
                                    return (
                                        <div key={e.id} style={{ padding: '20px', borderBottom: '1px solid #eee', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <div>
                                                <h3>{e.title}</h3>
                                                <p style={{ color: '#666', margin: '5px 0' }}>{e.subject} | {e.questions.length} Questions</p>
                                                <small style={{ color: '#888' }}>Time Limit: {e.timeLimit} minutes</small>
                                            </div>
                                            <div>
                                                {taken ? (
                                                    <span style={{ color: 'green', fontWeight: 'bold', border: '1px solid green', padding: '5px 15px', borderRadius: '5px' }}>
                                                        COMPLETED
                                                    </span>
                                                ) : (
                                                    <button
                                                        className="btn"
                                                        style={{ backgroundColor: '#28a745', color: 'white', padding: '10px 25px' }}
                                                        onClick={() => startExam(e)}
                                                    >
                                                        Start Exam
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        <button className="btn btn-secondary" style={{ marginTop: '20px' }} onClick={() => setView('dashboard')}>Back to Dashboard</button>
                    </div>
                )}

                {view === 'video-lessons' && (
                    <div style={styles.card}>
                        <div style={{ textAlign: 'center', marginBottom: '40px' }}>
                            <h2 className="section-title">Video Lessons</h2>
                            <p className="text-gray-600">Watch recorded lessons and tutorials</p>
                        </div>

                        {/* Category Filter */}
                        <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', marginBottom: '40px', flexWrap: 'wrap' }}>
                            {videoCategories.map((category) => (
                                <button
                                    key={category}
                                    onClick={() => setSelectedCategory(category)}
                                    className="btn"
                                    style={{
                                        backgroundColor: selectedCategory === category ? 'var(--primary-color)' : '#f8f9fa',
                                        color: selectedCategory === category ? 'white' : '#666',
                                        border: '1px solid #ddd',
                                        borderRadius: '25px',
                                        padding: '8px 20px'
                                    }}
                                >
                                    {category}
                                </button>
                            ))}
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '30px' }}>
                            {filteredVideos.map((video, index) => {
                                const embedUrl = getEmbedUrl(video.youtubeUrl);
                                return (
                                    <motion.div
                                        key={video._id}
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: index * 0.1 }}
                                        style={{
                                            backgroundColor: 'white',
                                            borderRadius: '12px',
                                            boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
                                            overflow: 'hidden',
                                            border: '1px solid #eee'
                                        }}
                                    >
                                        <div style={{ position: 'relative', paddingTop: '56.25%', backgroundColor: '#000' }}>
                                            {embedUrl ? (
                                                <iframe
                                                    src={embedUrl}
                                                    title={video.title}
                                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                                    allowFullScreen
                                                    style={{
                                                        position: 'absolute',
                                                        top: 0,
                                                        left: 0,
                                                        width: '100%',
                                                        height: '100%',
                                                        border: 'none'
                                                    }}
                                                ></iframe>
                                            ) : (
                                                <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
                                                    Invalid Video URL
                                                </div>
                                            )}
                                        </div>
                                        <div style={{ padding: '20px' }}>
                                            <span style={{
                                                display: 'inline-block',
                                                padding: '4px 12px',
                                                backgroundColor: '#e8f5e9',
                                                color: 'var(--primary-color)',
                                                borderRadius: '15px',
                                                fontSize: '0.8rem',
                                                fontWeight: 'bold',
                                                marginBottom: '10px'
                                            }}>
                                                {video.category || 'General'}
                                            </span>
                                            <h3 style={{ fontSize: '1.2rem', margin: '0 0 10px 0', color: '#333' }}>{video.title}</h3>
                                            <p style={{ fontSize: '0.9rem', color: '#666', marginBottom: '15px', height: '3.6em', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' }}>
                                                {video.description}
                                            </p>
                                            <div style={{ fontSize: '0.8rem', color: '#999' }}>
                                                Uploaded on {new Date(video.date).toLocaleDateString()}
                                            </div>
                                        </div>
                                    </motion.div>
                                );
                            })}
                        </div>

                        {filteredVideos.length === 0 && (
                            <div style={{ textAlign: 'center', color: '#999', padding: '40px' }}>
                                No video lessons found in this category.
                            </div>
                        )}
                    </div>
                )}

                {view === 'assignments' && (
                    <div style={styles.card}>
                        <h2>My Assignments</h2>
                        {assignments.map(a => (
                            <div key={a.id} style={{ padding: '20px', borderBottom: '1px solid #eee' }}>
                                <h3>{a.title} ({a.subject})</h3>
                                <p style={{ color: '#666' }}><strong>Due Date:</strong> {a.dueDate}</p>
                                <p>{a.description}</p>
                                <hr />
                                <div style={{ marginTop: '15px' }}>
                                    <label><strong>Submit Answer:</strong></label>
                                    <textarea
                                        style={{ ...styles.input, height: '100px', margin: '10px 0' }}
                                        placeholder="Type your answer here..."
                                        value={assignmentAnswers[a.id] || ''}
                                        onChange={(e) => setAssignmentAnswers(prev => ({ ...prev, [a.id]: e.target.value }))}
                                    ></textarea>
                                    <button
                                        className="btn btn-primary"
                                        onClick={() => handleAssignmentSubmit(a)}
                                    >
                                        Submit Assignment
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {view === 'exam' && activeExam && (
                    <div style={styles.card}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                            <div>
                                <h2 style={{ margin: 0 }}>{activeExam.title}</h2>
                                <p style={{ margin: 0, color: '#666' }}>{activeExam.subject}</p>
                            </div>
                            <div style={{ padding: '10px 20px', backgroundColor: '#f8f9fa', borderRadius: '10px', boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.05)', textAlign: 'center' }}>
                                <div style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '1px', color: '#666' }}>Time Remaining</div>
                                <div style={{ fontSize: '1.8rem', fontWeight: 'bold', color: timeLeft < 60 ? '#dc3545' : 'var(--primary-color)' }}>
                                    {Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}
                                </div>
                            </div>
                        </div>

                        <div style={{ backgroundColor: '#e9ecef', borderRadius: '10px', height: '8px', marginBottom: '30px', overflow: 'hidden' }}>
                            <div style={{
                                width: `${((currentQuestionIdx + 1) / activeExam.questions.length) * 100}%`,
                                height: '100%',
                                backgroundColor: 'var(--primary-color)',
                                transition: 'width 0.3s ease'
                            }}></div>
                        </div>

                        <div style={{ marginBottom: '40px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '15px' }}>
                                <h3 style={{ margin: 0 }}>Question {currentQuestionIdx + 1} of {activeExam.questions.length}</h3>
                            </div>

                            <p style={{ fontSize: '1.4rem', lineHeight: '1.5', color: '#333', marginBottom: '25px', padding: '20px', backgroundColor: '#fdfdfd', borderRadius: '8px', border: '1px solid #eee' }}>
                                {activeExam.questions[currentQuestionIdx].question}
                            </p>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }} className="grid-responsive">
                                {activeExam.questions[currentQuestionIdx].options.map((opt, oIdx) => (
                                    <button
                                        key={oIdx}
                                        onClick={() => setExamAnswers({ ...examAnswers, [currentQuestionIdx]: oIdx })}
                                        style={{
                                            padding: '20px',
                                            borderRadius: '12px',
                                            border: '2px solid',
                                            borderColor: examAnswers[currentQuestionIdx] === oIdx ? 'var(--primary-color)' : '#e9ecef',
                                            background: examAnswers[currentQuestionIdx] === oIdx ? '#f0fff4' : '#fff',
                                            cursor: 'pointer',
                                            textAlign: 'left',
                                            fontSize: '1.1rem',
                                            transition: 'all 0.2s ease',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '15px',
                                            boxShadow: examAnswers[currentQuestionIdx] === oIdx ? '0 4px 12px rgba(0,135,81,0.1)' : 'none'
                                        }}
                                    >
                                        <div style={{
                                            width: '30px',
                                            height: '30px',
                                            borderRadius: '50%',
                                            border: '2px solid',
                                            borderColor: examAnswers[currentQuestionIdx] === oIdx ? 'var(--primary-color)' : '#ccc',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            fontWeight: 'bold',
                                            backgroundColor: examAnswers[currentQuestionIdx] === oIdx ? 'var(--primary-color)' : 'transparent',
                                            color: examAnswers[currentQuestionIdx] === oIdx ? 'white' : '#666'
                                        }}>
                                            {String.fromCharCode(65 + oIdx)}
                                        </div>
                                        {opt}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '2px solid #eee', paddingTop: '30px' }}>
                            <button
                                className="btn"
                                onClick={() => setCurrentQuestionIdx(currentQuestionIdx - 1)}
                                disabled={currentQuestionIdx === 0}
                                style={{
                                    padding: '12px 25px',
                                    backgroundColor: currentQuestionIdx === 0 ? '#eee' : '#6c757d',
                                    color: 'white',
                                    cursor: currentQuestionIdx === 0 ? 'not-allowed' : 'pointer',
                                    opacity: currentQuestionIdx === 0 ? 0.5 : 1
                                }}
                            >
                                ← Previous
                            </button>

                            {currentQuestionIdx < activeExam.questions.length - 1 ? (
                                <button
                                    className="btn btn-primary"
                                    onClick={() => setCurrentQuestionIdx(currentQuestionIdx + 1)}
                                    style={{ padding: '12px 25px' }}
                                >
                                    Next Question →
                                </button>
                            ) : (
                                <button
                                    className="btn"
                                    onClick={() => { if (window.confirm('Are you sure you want to finish and submit?')) submitExam(); }}
                                    style={{ padding: '12px 40px', backgroundColor: '#28a745', color: 'white', fontWeight: 'bold' }}
                                >
                                    Finish & Submit Exam
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="container" style={{ padding: '60px 20px', maxWidth: '500px' }}>
            <h1 className="section-title" style={{ textAlign: 'center' }}>Student Portal Login</h1>
            <div style={styles.loginCard}>
                <form onSubmit={handleLogin}>
                    <div style={styles.formGroup}>
                        <label style={styles.label}>Registration Number</label>
                        <input
                            type="text"
                            value={regNumber}
                            onChange={(e) => setRegNumber(e.target.value)}
                            placeholder="e.g. SCH/2026/001"
                            required
                            style={styles.input}
                        />
                    </div>
                    <div style={styles.formGroup}>
                        <label style={styles.label}>Password</label>
                        <input
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter your password"
                            required
                            style={styles.input}
                        />
                    </div>
                    {error && <p style={styles.error}>{error}</p>}
                    <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '12px' }} disabled={isLoading}>
                        {isLoading ? 'Logging in...' : 'Access Portal'}
                    </button>
                </form>
                <div style={{ marginTop: '20px', fontSize: '0.9rem', color: '#666', background: '#f8f9fa', padding: '15px', borderRadius: '5px' }}>
                    <p style={{ marginTop: 0 }}><strong>Demo Credentials:</strong></p>
                    <p>Reg No: SCH/2026/001</p>
                    <p style={{ marginBottom: 0 }}>Password: password123</p>
                </div>
            </div>
        </div>
    );
};

const styles = {
    dashboardGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
        gap: '20px',
    },
    loginCard: {
        backgroundColor: 'white',
        padding: '30px',
        borderRadius: '8px',
        boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
    },
    card: {
        backgroundColor: 'white',
        padding: '25px',
        borderRadius: '8px',
        boxShadow: '0 2px 5px rgba(0,0,0,0.1)',
        marginBottom: '20px'
    },
    actionCard: {
        backgroundColor: '#f8f9fa',
        padding: '25px',
        borderRadius: '8px',
        border: '1px solid #eee',
        textAlign: 'center',
        boxShadow: '0 2px 4px rgba(0,0,0,0.05)'
    },
    formGroup: {
        marginBottom: '20px',
    },
    label: {
        display: 'block',
        marginBottom: '8px',
        fontWeight: 'bold',
    },
    input: {
        width: '100%',
        padding: '12px',
        border: '1px solid #ddd',
        borderRadius: '5px',
        fontSize: '1rem',
    },
    error: {
        color: '#dc3545',
        marginBottom: '15px',
        textAlign: 'center'
    },
    table: {
        width: '100%',
        borderCollapse: 'collapse',
        marginTop: '10px',
        backgroundColor: 'white',
        boxShadow: '0 2px 5px rgba(0,0,0,0.1)',
    },
    th: {
        border: '1px solid #ddd',
        padding: '12px',
        backgroundColor: 'var(--primary-color)',
        color: 'white',
        textAlign: 'left',
    },
    td: {
        border: '1px solid #ddd',
        padding: '12px',
    },
    resultSheet: {
        backgroundColor: 'white',
        padding: '20px',
        marginTop: '0px',
        color: '#000',
        maxWidth: '750px',
        margin: '0 auto',
        fontSize: '0.8rem',
    },
    resultHeader: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '20px',
        borderBottom: '1.5px solid #333',
        paddingBottom: '5px',
        marginBottom: '5px',
    },
    resultLogo: {
        width: '60px',
        height: '60px',
        objectFit: 'contain',
    },
    schoolInfo: {
        textAlign: 'center',
    },
    schoolName: {
        margin: '0 0 2px 0',
        color: '#004d40',
        fontSize: '1.3rem',
        textTransform: 'uppercase',
    },
    schoolMotto: {
        margin: '0 0 5px 0',
        fontSize: '0.9rem',
        color: '#555',
    },
    reportTitle: {
        textAlign: 'center',
        fontSize: '1.2rem',
        fontWeight: 'bold',
        textDecoration: 'underline',
        margin: '10px 0',
        textTransform: 'uppercase',
    },
    studentDetailsGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(2, 1fr)',
        gap: '10px',
        marginBottom: '15px',
        border: '1px solid #ddd',
        padding: '10px',
        backgroundColor: '#fcfcfc',
    },
    detailItem: {
        fontSize: '0.85rem',
    },
    resultTable: {
        width: '100%',
        borderCollapse: 'collapse',
        marginBottom: '20px',
    },
    rth: {
        border: '1px solid #000',
        padding: '6px',
        backgroundColor: '#f0f0f0',
        textAlign: 'left',
        fontSize: '0.8rem',
    },
    rtd: {
        border: '1px solid #000',
        padding: '6px',
        fontSize: '0.8rem',
    },
    signatureSection: {
        display: 'flex',
        justifyContent: 'space-between',
        marginTop: '30px',
    },
    sigBox: {
        textAlign: 'center',
        width: '180px',
    },
    sigLine: {
        borderBottom: '1px solid #000',
        marginBottom: '5px',
    }
};

// Add Print Styles
const printStyles = `
@media print {
    body * {
        visibility: hidden;
    }
    #printable-result, #printable-result * {
        visibility: visible;
    }
    #printable-result {
        position: absolute;
        left: 0;
        top: 0;
        width: 100%;
        margin: 0;
        padding: 20px;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }
    .no-print {
        display: none !important;
    }
}
`;

if (typeof document !== 'undefined') {
    const styleSheet = document.createElement("style");
    styleSheet.innerText = printStyles;
    document.head.appendChild(styleSheet);
}

export default StudentPortal;
