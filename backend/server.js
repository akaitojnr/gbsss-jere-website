const path = require('path');
// Only load .env file if MONGO_URI is not already set (for local development)
// Last Revert Sync: 2026-02-15 20:38
if (!process.env.MONGO_URI) {
    require('dotenv').config({ path: path.resolve(__dirname, '.env') });
}
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const XLSX = require('xlsx');
const multer = require('multer');
const nodemailer = require('nodemailer');
const mongoose = require('mongoose');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');

// Models
const Student = require('./models/Student');
const Assignment = require('./models/Assignment');
const CBTExam = require('./models/CBTExam');
const Submission = require('./models/Submission');
const News = require('./models/News');
const Gallery = require('./models/Gallery');
const Contact = require('./models/Contact');
const Config = require('./models/Config');
const AdmissionPin = require('./models/AdmissionPin');
const SessionBackup = require('./models/SessionBackup');
const videoLessonRoutes = require('./routes/videoLessons');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/school_db';
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || 'gbsss@jere/admin';

let connectionPromise = null;
let lastDbError = null;

// Connect to MongoDB (with connection pooling and deduplication for serverless)
const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return true;
    }
    if (!connectionPromise) {
        connectionPromise = mongoose.connect(MONGO_URI, {
            serverSelectionTimeoutMS: 5000,
            socketTimeoutMS: 45000,
        }).then(() => {
            lastDbError = null;
            console.log('Connected to MongoDB');
            return true;
        }).catch((err) => {
            lastDbError = err.message;
            console.error('MongoDB connection error:', err);
            return false;
        }).finally(() => {
            connectionPromise = null;
        });
    }
    return connectionPromise;
};

// Initialize connection
connectDB();

app.use(cors());
app.use(bodyParser.json());
// Serve uploads - important for Vercel to route correctly if filesystem is used transiently or for static assets in repo
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const DB_EXEMPT_PATHS = new Set(['/ping', '/db-status', '/cloudinary-test', '/upload', '/admin/login']);
app.use('/api', async (req, res, next) => {
    if (DB_EXEMPT_PATHS.has(req.path)) {
        return next();
    }
    const connected = await connectDB();
    if (!connected && mongoose.connection.readyState !== 1) {
        return res.status(503).json({
            success: false,
            message: `Database unavailable${lastDbError ? `: ${lastDbError}` : ''}`
        });
    }
    next();
});

// Health check endpoint
app.get('/api/ping', async (req, res) => {
    await connectDB();
    res.json({ success: true, message: 'pong', time: new Date().toISOString() });
});

// Cloudinary Diagnostic Route
app.get('/api/cloudinary-test', async (req, res) => {
    try {
        const result = await cloudinary.api.ping();
        res.json({
            success: true,
            message: "Cloudinary is correctly configured!",
            result,
            config: {
                cloud_name: process.env.CLOUDINARY_CLOUD_NAME ? 'SET' : 'MISSING',
                api_key: process.env.CLOUDINARY_API_KEY ? 'SET' : 'MISSING',
                api_secret: process.env.CLOUDINARY_API_SECRET ? 'SET' : 'MISSING'
            }
        });
    } catch (err) {
        console.error("Cloudinary Test Error:", err);
        res.status(500).json({
            success: false,
            message: "Cloudinary configuration error: " + err.message,
            error: err,
            details: "Check that your CLOUDINARY_API_SECRET and other keys in Vercel match exactly what is in your Cloudinary Dashboard."
        });
    }
});

// DB Status check
app.get('/api/db-status', async (req, res) => {
    await connectDB();
    const state = mongoose.connection.readyState;
    const states = {
        0: 'disconnected',
        1: 'connected',
        2: 'connecting',
        3: 'disconnecting'
    };
    res.json({
        success: true,
        state: states[state] || 'unknown',
        uri_configured: !!process.env.MONGO_URI,
        uri_masked: process.env.MONGO_URI ? process.env.MONGO_URI.replace(/:([^@]+)@/, ':****@') : 'not set'
    });
});

// Routes

// Configure Cloudinary
const isCloudinaryConfigured =
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET;

if (isCloudinaryConfigured) {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(),
        api_key: process.env.CLOUDINARY_API_KEY.trim(),
        api_secret: process.env.CLOUDINARY_API_SECRET.trim()
    });
}

// Configure Storage (Cloudinary or Local Fallback)
let storage;
if (isCloudinaryConfigured) {
    console.log('✅ Using Cloudinary Storage');
    storage = new CloudinaryStorage({
        cloudinary: cloudinary,
        params: {
            folder: 'school-gallery',
            allowed_formats: ['jpg', 'png', 'jpeg', 'gif'],
        },
    });
} else {
    console.log('⚠️ Cloudinary config missing. Using local storage fallback.');
    storage = multer.diskStorage({
        destination: (req, file, cb) => {
            const uploadDir = path.join(__dirname, 'uploads');
            if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
            cb(null, uploadDir);
        },
        filename: (req, file, cb) => {
            cb(null, Date.now() + '-' + file.originalname);
        },
    });
}

const upload = multer({ storage });

// Memory Storage for Imports (to avoid disk write issues on serverless/Vercel)
const uploadMemory = multer({ storage: multer.memoryStorage() });

// Routes
app.use('/api/video-lessons', videoLessonRoutes);

// Get Gallery
app.get('/api/gallery', async (req, res) => {
    await connectDB();
    try {
        const gallery = await Gallery.find().sort({ createdAt: -1 });
        res.json(gallery);
    } catch (err) {
        console.error("Gallery Fetch Error:", err);
        res.status(500).json({ success: false, message: err.message, stack: err.stack });
    }
});

// Add to Gallery (Supports Cloudinary and Local Fallback)
app.post('/api/gallery', (req, res) => {
    upload.single('image')(req, res, async (err) => {
        if (err) {
            console.error("Gallery Upload Error:", err);
            return res.status(500).json({ success: false, message: 'Upload failed: ' + err.message });
        }

        const { title } = req.body;
        const file = req.file;

        if (!file || !title) {
            return res.status(400).json({ success: false, message: 'Title and Image are required' });
        }

        try {
            await connectDB();
            const count = await Gallery.countDocuments();
            // If it's local storage, we want a relative URL. If Cloudinary, it's the full path.
            const imageUrl = isCloudinaryConfigured ? file.path : `/uploads/${file.filename}`;

            const newImage = new Gallery({
                id: Date.now(),
                title,
                url: imageUrl,
                public_id: isCloudinaryConfigured ? file.filename : null
            });
            await newImage.save();
            res.json({ success: true, image: newImage });
        } catch (dbErr) {
            console.error("Gallery Save Error (DB):", dbErr);
            res.status(500).json({ success: false, message: 'Failed to save image to database: ' + dbErr.message });
        }
    });
});

// Delete from Gallery
app.delete('/api/gallery/:id', async (req, res) => {
    await connectDB();
    try {
        const image = await Gallery.findOne({ id: req.params.id });
        if (!image && mongoose.isValidObjectId(req.params.id)) {
            // Try finding by _id if numeric id fails
            image = await Gallery.findById(req.params.id);
        }

        if (!image) return res.status(404).json({ success: false, message: 'Image not found' });

        // Delete from Cloudinary if it has a public_id
        if (image.public_id) {
            try {
                await cloudinary.uploader.destroy(image.public_id);
            } catch (cloudErr) {
                console.warn("Cloudinary Deletion Error (non-fatal):", cloudErr.message);
            }
        }

        await Gallery.deleteOne({ _id: image._id });

        // Delete local file if it exists (legacy support)
        if (image.url.includes('/uploads/')) {
            const filename = image.url.split('/uploads/').pop();
            const filePath = path.join(__dirname, 'uploads', filename);
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        }

        res.json({ success: true, message: 'Image deleted' });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Delete failed' });
    }
});

// Get News
app.get('/api/news', async (req, res) => {
    await connectDB();
    try {
        const news = await News.find().sort({ createdAt: -1 });
        res.json(news);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Add News Article
app.post('/api/news', async (req, res) => {
    await connectDB();
    const { title, date, content } = req.body;
    try {
        const newArticle = new News({
            id: Date.now(),
            title,
            date,
            content
        });
        await newArticle.save();
        res.json({ success: true, article: newArticle });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Failed' });
    }
});

// Update News Article
app.put('/api/news/:id', async (req, res) => {
    await connectDB();
    const { id } = req.params;
    const { title, date, content } = req.body;
    try {
        let article = await News.findOne({ id: id });
        if (!article) return res.status(404).json({ message: 'Not found' });

        article.title = title;
        article.date = date;
        article.content = content;
        await article.save();
        res.json({ success: true, article });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});

// Delete News Article
app.delete('/api/news/:id', async (req, res) => {
    await connectDB();
    try {
        const result = await News.deleteOne({ id: req.params.id });
        if (result.deletedCount === 0) return res.status(404).json({ message: 'Not found' });
        res.json({ success: true, message: 'Article deleted' });
    } catch (err) {
        res.status(500).json({ success: false });
    }
});

// Helpers
const calculateGrade = (score) => {
    if (score >= 75) return 'A';
    if (score >= 70) return 'B2';
    if (score >= 65) return 'B3';
    if (score >= 60) return 'C4';
    if (score >= 55) return 'C5';
    if (score >= 50) return 'C6';
    if (score >= 45) return 'D7';
    if (score >= 40) return 'E8';
    return 'F9';
};

const calculateClassRankings = async (className, term, session) => {
    console.log(`Calculating rankings for class: ${className} (${term || 'Default'} - ${session || 'Default'})`);
    const summary = { class: className, term, session, studentCount: 0, updates: [] };
    try {
        const students = await Student.find({ class: className });
        if (students.length === 0) {
            console.log(`No students found in class: ${className}`);
            return { ...summary, message: 'No students found' };
        }

        summary.studentCount = students.length;

        // Calculate total scores based on term/session or legacy
        const studentScores = students.map(student => {
            let resultsToSum = [];
            if (term && session) {
                const termData = student.termlyResults.find(tr => tr.term === term && tr.session === session);
                resultsToSum = termData ? termData.results : [];
            } else {
                resultsToSum = student.results || [];
            }
            const totalScore = resultsToSum.reduce((sum, res) => sum + (res.score || 0), 0);
            const averageScore = resultsToSum.length > 0 ? (totalScore / resultsToSum.length) : 0;
            return {
                id: student._id,
                student,
                totalScore,
                averageScore,
                subjectCount: resultsToSum.length,
                name: student.name
            };
        });

        const rankedStudents = studentScores
            .filter(s => s.subjectCount > 0)
            .sort((a, b) => b.averageScore - a.averageScore);

        const suffix = (rank) => {
            const j = rank % 10, k = rank % 100;
            if (j === 1 && k !== 11) return "st";
            if (j === 2 && k !== 12) return "nd";
            if (j === 3 && k !== 13) return "rd";
            return "th";
        };

        const bulkOps = [];
        let currentRank = 1;
        for (let i = 0; i < rankedStudents.length; i++) {
            if (i > 0 && rankedStudents[i].averageScore < rankedStudents[i - 1].averageScore) {
                currentRank = i + 1;
            }
            const positionString = `${currentRank}${suffix(currentRank)}`;

            if (term && session) {
                bulkOps.push({
                    updateOne: {
                        filter: {
                            _id: rankedStudents[i].id,
                            termlyResults: { $elemMatch: { term, session } }
                        },
                        update: { $set: { "termlyResults.$.position": positionString } }
                    }
                });
            } else {
                bulkOps.push({
                    updateOne: {
                        filter: { _id: rankedStudents[i].id },
                        update: { $set: { position: positionString } }
                    }
                });
            }

            summary.updates.push({
                name: rankedStudents[i].name,
                position: positionString,
                score: rankedStudents[i].totalScore,
                average: rankedStudents[i].averageScore.toFixed(2)
            });
        }

        // Keep students without scores in this term/session as N/A
        for (const item of studentScores) {
            if (item.subjectCount > 0) continue;
            if (term && session) {
                bulkOps.push({
                    updateOne: {
                        filter: {
                            _id: item.id,
                            termlyResults: { $elemMatch: { term, session } }
                        },
                        update: { $set: { "termlyResults.$.position": "N/A" } }
                    }
                });
            } else {
                bulkOps.push({
                    updateOne: {
                        filter: { _id: item.id },
                        update: { $set: { position: "N/A" } }
                    }
                });
            }
        }

        if (bulkOps.length > 0) {
            await Student.bulkWrite(bulkOps);
        }

        console.log(`Rankings updated for ${className} ${term || ''} ${session || ''}`);
        return { ...summary, success: true };
    } catch (error) {
        console.error(`Error calculating rankings for ${className}:`, error);
        return { ...summary, success: false, error: error.message };
    }
};

// Admin Login (moved up for organization)
app.post('/api/admin/login', async (req, res) => {
    const { username, password } = req.body;
    if (username === ADMIN_USER && password === ADMIN_PASS) {
        res.json({ success: true });
    } else {
        res.status(401).json({ success: false, message: 'Invalid Admin credentials' });
    }
});

// Student Login
app.post('/api/login', async (req, res) => {
    await connectDB();
    const { regNumber, password } = req.body;
    try {
        const student = await Student.findOne({ regNumber });
        if (student && student.password === password) {
            if (student.isBlocked) {
                return res.status(403).json({ success: false, message: 'Your access to results has been suspended. Please contact the school administrator.' });
            }
            const { password: _, ...studentData } = student.toObject();
            res.json({ success: true, student: studentData });
        } else {
            res.status(401).json({ success: false, message: 'Invalid credentials' });
        }
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Get All Students (Admin)
app.get('/api/students', async (req, res) => {
    await connectDB();
    try {
        const students = await Student.find({}, '-password'); // Exclude password
        res.json(students);
    } catch (err) {
        res.status(500).json({ message: 'Error fetching students' });
    }
});

// Verify Student Result (Public via QR Code)
app.get('/api/students/verify/:regNumber', async (req, res) => {
    await connectDB();
    const { regNumber } = req.params;
    try {
        // Exclude password for security
        const student = await Student.findOne({ regNumber }, '-password');
        if (!student) return res.status(404).json({ success: false, message: 'Student not found' });

        res.json({ success: true, student });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Verification lookup failed' });
    }
});

// Add New Student
app.post('/api/students', async (req, res) => {
    await connectDB();
    const { regNumber, password, name, class: studentClass, position, results } = req.body;
    if (!regNumber || !password || !name || !studentClass) {
        return res.status(400).json({ success: false, message: 'Missing fields' });
    }

    try {
        const existing = await Student.findOne({ regNumber });
        if (existing) return res.status(400).json({ success: false, message: 'Student exists' });

        const newStudent = new Student({
            regNumber,
            password,
            name,
            class: studentClass,
            position: position || 'N/A',
            results: results || []
        });
        await newStudent.save();
        await calculateClassRankings(studentClass);
        res.json({ success: true, message: 'Student added successfully' });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// API Endpoint to manually trigger ranking calculation
app.post('/api/students/calculate-rankings/:class', async (req, res) => {
    await connectDB();
    const { class: className } = req.params;
    const { term, session } = req.query;
    try {
        const summary = await calculateClassRankings(className, term, session);
        res.json({ success: true, message: `Rankings updated for ${className} ${term || ''} ${session || ''}`, summary });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Recalculate rankings across all classes for a given term & session
app.post('/api/students/calculate-all-rankings', async (req, res) => {
    const term = req.body?.term || req.query?.term;
    const session = req.body?.session || req.query?.session;
    try {
        const classes = await Student.distinct('class');
        const summaries = [];
        for (const className of classes) {
            const summary = await calculateClassRankings(className, term, session);
            summaries.push({ class: className, rankedCount: summary.updates?.length || 0, success: summary.success });
        }
        res.json({
            success: true,
            message: `Recalculated rankings for ${classes.length} classes (${term || 'Legacy'} ${session || ''})`,
            summaries
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Restore historical termly positions from a saved SessionBackup
app.post('/api/session-backups/:id/restore-positions', async (req, res) => {
    const targetSession = req.body?.session;
    const targetTerm = req.body?.term;
    try {
        const backup = await SessionBackup.findById(req.params.id).lean();
        if (!backup) return res.status(404).json({ success: false, message: 'Backup not found' });

        const sessionToRestore = targetSession || backup.session;
        const bulkOps = [];

        for (const s of (backup.sessionResults || [])) {
            for (const tr of (s.termlyResults || [])) {
                if (tr.session !== sessionToRestore) continue;
                if (targetTerm && tr.term !== targetTerm) continue;
                bulkOps.push({
                    updateOne: {
                        filter: {
                            regNumber: s.regNumber,
                            termlyResults: { $elemMatch: { session: tr.session, term: tr.term } }
                        },
                        update: { $set: { "termlyResults.$.position": tr.position || 'N/A' } }
                    }
                });
            }
        }

        let modifiedCount = 0;
        if (bulkOps.length > 0) {
            const result = await Student.bulkWrite(bulkOps);
            modifiedCount = result.modifiedCount || 0;
        }

        res.json({
            success: true,
            message: `Restored ${bulkOps.length} termly position records (${modifiedCount} updated) for ${sessionToRestore}.`,
            matchedOps: bulkOps.length,
            modifiedCount
        });
    } catch (err) {
        console.error('Restore positions error:', err);
        res.status(500).json({ success: false, message: 'Restore failed: ' + err.message });
    }
});

// Update Student
app.put('/api/students/:regNumber', async (req, res) => {
    await connectDB();
    const { regNumber } = req.params;
    const { password, name, class: studentClass, position, results } = req.body;

    try {
        const student = await Student.findOne({ regNumber });
        if (!student) return res.status(404).json({ message: 'Not found' });

        if (password) student.password = password;
        if (name) student.name = name;
        if (studentClass) student.class = studentClass;
        if (position !== undefined) student.position = position;
        if (results !== undefined) student.results = results;

        await student.save();
        console.log(`[Update Student] Student ${student.regNumber} updated. Results: ${student.results?.length || 0}, Termly: ${student.termlyResults?.length || 0}`);
        await calculateClassRankings(student.class);
        res.json({ success: true, message: 'Student updated successfully' });
    } catch (err) {
        res.status(500).json({ message: 'Update failed' });
    }
});

// Delete Student
app.delete('/api/students/:regNumber', async (req, res) => {
    await connectDB();
    try {
        await Student.deleteOne({ regNumber: req.params.regNumber });
        res.json({ success: true, message: 'Student deleted' });
    } catch (err) {
        res.status(500).json({ message: 'Delete failed' });
    }
});

// Toggle Student Block Status
app.put('/api/students/:regNumber/toggle-block', async (req, res) => {
    await connectDB();
    const { regNumber } = req.params;
    try {
        const student = await Student.findOne({ regNumber });
        if (!student) return res.status(404).json({ success: false, message: 'Student not found' });

        student.isBlocked = !student.isBlocked;
        console.log(`[Toggle Block] Student ${student.regNumber} (${student.name}) set to ${student.isBlocked}. Legacy results: ${student.results?.length || 0}, Termly entries: ${student.termlyResults?.length || 0}`);
        await student.save();

        res.json({ success: true, isBlocked: student.isBlocked, message: `Access ${student.isBlocked ? 'denied' : 'allowed'} for ${student.name}` });
    } catch (err) {
        console.error('Toggle block error:', err);
        res.status(500).json({ success: false, message: 'Server error during toggle' });
    }
});

// Helper: Determine next class or graduation status
const classifyPromotionTarget = (className) => {
    const trimmed = (className || '').trim();
    const match = trimmed.match(/^(SSS|SS)(\s*)([123])(.*)$/i);
    if (!match) return { action: 'keep', fromLevel: null, nextClass: trimmed };

    const [, prefix, space, level, suffix] = match;
    if (level === '1') {
        return { action: 'promote', fromLevel: 1, nextClass: `${prefix.toUpperCase()}${space}2${suffix}` };
    }
    if (level === '2') {
        return { action: 'promote', fromLevel: 2, nextClass: `${prefix.toUpperCase()}${space}3${suffix}` };
    }
    return { action: 'graduate', fromLevel: 3, nextClass: null };
};

// Helper: Build full session snapshot (and migrate legacy results into 1st Term termlyResults)
const buildSessionBackupData = (students, fromSession) => {
    const graduatingStudents = [];
    const sessionResults = [];
    let ss1ToSs2Count = 0;
    let ss2ToSs3Count = 0;
    let legacyMigratedCount = 0;

    const prepared = students.map((student) => {
        const target = classifyPromotionTarget(student.class);
        const existingTermly = Array.isArray(student.termlyResults)
            ? student.termlyResults.map(tr => ({
                term: tr.term,
                session: tr.session,
                position: tr.position || 'N/A',
                results: (tr.results || []).map(r => ({ subject: r.subject, score: r.score, grade: r.grade }))
            }))
            : [];

        const legacyResults = Array.isArray(student.results)
            ? student.results.map(r => ({ subject: r.subject, score: r.score, grade: r.grade }))
            : [];

        let migratedLegacy = false;
        const hasFirstTermForSession = existingTermly.some(
            tr => tr.session === fromSession && tr.term === '1st Term'
        );
        if (legacyResults.length > 0 && !hasFirstTermForSession) {
            existingTermly.push({
                term: '1st Term',
                session: fromSession,
                position: student.position || 'N/A',
                results: legacyResults
            });
            migratedLegacy = true;
            legacyMigratedCount++;
        }

        const fromSessionTermly = existingTermly.filter(tr => tr.session === fromSession);

        sessionResults.push({
            regNumber: student.regNumber,
            name: student.name,
            class: student.class,
            position: student.position || 'N/A',
            legacyResults,
            termlyResults: fromSessionTermly
        });

        if (target.action === 'graduate') {
            graduatingStudents.push({
                regNumber: student.regNumber,
                name: student.name,
                class: student.class,
                position: student.position || 'N/A',
                legacyResults,
                termlyResults: existingTermly
            });
        } else if (target.fromLevel === 1) {
            ss1ToSs2Count++;
        } else if (target.fromLevel === 2) {
            ss2ToSs3Count++;
        }

        return { student, target, existingTermly, migratedLegacy };
    });

    return {
        prepared,
        graduatingStudents,
        sessionResults,
        summary: {
            totalStudentsBackedUp: students.length,
            graduatingCount: graduatingStudents.length,
            promotedCount: ss1ToSs2Count + ss2ToSs3Count,
            ss1ToSs2Count,
            ss2ToSs3Count,
            legacyMigratedCount
        }
    };
};

// List Session Backups (metadata only)
app.get('/api/session-backups', async (req, res) => {
    try {
        const backups = await SessionBackup.find({}, 'session nextSession note summary createdAt')
            .sort({ createdAt: -1 })
            .lean();
        res.json(backups);
    } catch (err) {
        console.error('Error fetching session backups:', err);
        res.status(500).json({ success: false, message: 'Error fetching session backups' });
    }
});

// Download Full JSON Backup
app.get('/api/session-backups/:id', async (req, res) => {
    try {
        const backup = await SessionBackup.findById(req.params.id).lean();
        if (!backup) return res.status(404).json({ success: false, message: 'Backup not found' });
        if (req.query.download === '1') {
            const safeSession = (backup.session || 'session').replace(/[^a-z0-9_-]/gi, '_');
            res.setHeader('Content-Disposition', `attachment; filename="Backup_${safeSession}.json"`);
        }
        res.json(backup);
    } catch (err) {
        console.error('Error downloading JSON backup:', err);
        res.status(500).json({ success: false, message: 'Error fetching backup' });
    }
});

// Export Session Backup as Excel (.xlsx)
app.get('/api/session-backups/:id/export', async (req, res) => {
    try {
        const backup = await SessionBackup.findById(req.params.id).lean();
        if (!backup) return res.status(404).send('Backup not found');

        const wb = XLSX.utils.book_new();

        const summaryRows = [{
            'Archived Session': backup.session,
            'New Session': backup.nextSession,
            'Total Students Backed Up': backup.summary?.totalStudentsBackedUp || 0,
            'Graduating (SS3)': backup.summary?.graduatingCount || 0,
            'Promoted Total': backup.summary?.promotedCount || 0,
            'SS1 -> SS2': backup.summary?.ss1ToSs2Count || 0,
            'SS2 -> SS3': backup.summary?.ss2ToSs3Count || 0,
            'Legacy Results Migrated': backup.summary?.legacyMigratedCount || 0,
            'Created At': new Date(backup.createdAt).toLocaleString(),
            'Note': backup.note || ''
        }];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');

        const gradRows = [];
        for (const s of (backup.graduatingStudents || [])) {
            const terms = s.termlyResults || [];
            if (terms.length === 0 && (s.legacyResults || []).length === 0) {
                gradRows.push({
                    'Reg Number': s.regNumber,
                    'Name': s.name,
                    'Class': s.class,
                    'Session': backup.session,
                    'Term': 'N/A',
                    'Position': s.position || 'N/A',
                    'Subject': '',
                    'Score': '',
                    'Grade': ''
                });
                continue;
            }
            for (const tr of terms) {
                for (const r of (tr.results || [])) {
                    gradRows.push({
                        'Reg Number': s.regNumber,
                        'Name': s.name,
                        'Class': s.class,
                        'Session': tr.session,
                        'Term': tr.term,
                        'Position': tr.position || 'N/A',
                        'Subject': r.subject,
                        'Score': r.score,
                        'Grade': r.grade
                    });
                }
            }
        }
        XLSX.utils.book_append_sheet(
            wb,
            XLSX.utils.json_to_sheet(gradRows.length ? gradRows : [{ Info: 'No graduating students' }]),
            'Graduating SS3'
        );

        const allResultRows = [];
        for (const s of (backup.sessionResults || [])) {
            for (const tr of (s.termlyResults || [])) {
                for (const r of (tr.results || [])) {
                    allResultRows.push({
                        'Reg Number': s.regNumber,
                        'Name': s.name,
                        'Class': s.class,
                        'Session': tr.session,
                        'Term': tr.term,
                        'Position': tr.position || 'N/A',
                        'Subject': r.subject,
                        'Score': r.score,
                        'Grade': r.grade
                    });
                }
            }
        }
        XLSX.utils.book_append_sheet(
            wb,
            XLSX.utils.json_to_sheet(allResultRows.length ? allResultRows : [{ Info: 'No session results' }]),
            'All Session Results'
        );

        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const safeSession = (backup.session || 'session').replace(/[^a-z0-9_-]/gi, '_');
        res.setHeader('Content-Disposition', `attachment; filename="GBSSS_Backup_${safeSession}.xlsx"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buffer);
    } catch (err) {
        console.error('Error exporting backup:', err);
        res.status(500).send('Export failed');
    }
});

// Snapshot Backup Without Promoting
app.post('/api/students/backup-session', async (req, res) => {
    const fromSession = req.body?.fromSession || '2025/2026';
    const nextSession = req.body?.nextSession || fromSession;
    const note = req.body?.note || 'Manual snapshot backup';
    try {
        const students = await Student.find({}, '-password').lean();
        const { graduatingStudents, sessionResults, summary } = buildSessionBackupData(students, fromSession);
        const backup = await SessionBackup.create({
            session: fromSession,
            nextSession,
            note,
            summary,
            graduatingStudents,
            sessionResults
        });
        res.json({
            success: true,
            message: `Backed up ${students.length} students (${graduatingStudents.length} SS3) for ${fromSession}.`,
            backupId: backup._id,
            summary
        });
    } catch (err) {
        console.error('Backup session error:', err);
        res.status(500).json({ success: false, message: 'Backup failed: ' + err.message });
    }
});

// Backup Session & Promote Students to Next Class
app.post('/api/students/promote-session', async (req, res) => {
    const {
        fromSession = '2025/2026',
        toSession = '2026/2027',
        removeGraduating = true,
        clearLegacyResults = true,
        updateConfig = true,
        force = false
    } = req.body || {};

    if (!fromSession || !toSession || fromSession === toSession) {
        return res.status(400).json({
            success: false,
            message: 'fromSession and toSession must be provided and different.'
        });
    }

    try {
        const configDoc = await Config.findOne();
        if (!force && configDoc?.academics?.currentSession === toSession) {
            return res.status(409).json({
                success: false,
                message: `School session is already set to ${toSession}. Promotion was skipped to prevent double-promoting classes.`
            });
        }

        const students = await Student.find({}).lean();
        if (students.length === 0) {
            return res.status(400).json({ success: false, message: 'No students found in database.' });
        }

        const { prepared, graduatingStudents, sessionResults, summary } = buildSessionBackupData(students, fromSession);

        // 1. Save full archive backup BEFORE mutating or removing students
        const backup = await SessionBackup.create({
            session: fromSession,
            nextSession: toSession,
            note: `Session transition ${fromSession} -> ${toSession}`,
            summary,
            graduatingStudents,
            sessionResults
        });

        // 2. Promote SS1 -> SS2 and SS2 -> SS3 (and migrate legacy results into 1st Term history)
        const bulkOps = [];
        const graduatingIds = [];

        for (const item of prepared) {
            if (item.target.action === 'graduate') {
                graduatingIds.push(item.student._id);
                continue;
            }

            const updateFields = {
                termlyResults: item.existingTermly
            };
            if (item.target.action === 'promote') {
                updateFields.class = item.target.nextClass;
            }
            if (clearLegacyResults) {
                updateFields.results = [];
                updateFields.position = 'N/A';
            }

            bulkOps.push({
                updateOne: {
                    filter: { _id: item.student._id },
                    update: { $set: updateFields }
                }
            });
        }

        if (bulkOps.length > 0) {
            await Student.bulkWrite(bulkOps);
        }

        // 3. Remove graduating SS3 students from active Student collection (after backup succeeded)
        let removedGraduatingCount = 0;
        if (removeGraduating && graduatingIds.length > 0) {
            const delRes = await Student.deleteMany({ _id: { $in: graduatingIds } });
            removedGraduatingCount = delRes.deletedCount || 0;
        }

        // 4. Update active school session in Config
        if (updateConfig && configDoc) {
            configDoc.academics = {
                ...(configDoc.academics || {}),
                currentSession: toSession,
                currentTerm: 'First Term'
            };
            await configDoc.save();
        }

        res.json({
            success: true,
            message: `Session promoted (${fromSession} -> ${toSession}): ${summary.ss1ToSs2Count} SS1->SS2, ${summary.ss2ToSs3Count} SS2->SS3, ${removedGraduatingCount} SS3 graduated & archived.`,
            backupId: backup._id,
            summary: { ...summary, removedGraduatingCount }
        });
    } catch (err) {
        console.error('Promote session error:', err);
        res.status(500).json({ success: false, message: 'Promotion failed: ' + err.message });
    }
});

// Import Results from CSV
app.post('/api/import-results', uploadMemory.single('csv'), async (req, res) => {
    await connectDB();
    const file = req.file;
    const { term, session } = req.body;
    if (!file) return res.status(400).json({ message: 'No file' });

    try {
        const lines = file.buffer.toString('utf8').split('\n').filter(l => l.trim());
        if (lines.length < 2) return res.status(400).json({ message: 'Invalid CSV' });

        const headers = lines[0].split(',').map(h => h.trim());
        const subjectColumns = headers.slice(4);

        let importedCount = 0;
        const affectedClasses = new Set();
        for (let i = 1; i < lines.length; i++) {
            const values = lines[i].split(',').map(v => v.trim());
            if (values.length < 4) continue;

            const [regNumber, password, name, studentClass] = values;

            const results = [];
            for (let j = 0; j < subjectColumns.length; j++) {
                const score = parseInt(values[4 + j]);
                if (!isNaN(score) && score >= 0) {
                    results.push({
                        subject: subjectColumns[j],
                        score,
                        grade: calculateGrade(score)
                    });
                }
            }

            if (term && session) {
                const student = await Student.findOne({ regNumber });
                if (student) {
                    student.password = password;
                    student.name = name;
                    student.class = studentClass;
                    const termIdx = student.termlyResults.findIndex(tr => tr.term === term && tr.session === session);
                    if (termIdx !== -1) {
                        student.termlyResults[termIdx].results = results;
                    } else {
                        student.termlyResults.push({ term, session, results });
                    }
                    await student.save();
                } else {
                    await Student.create({
                        regNumber, password, name, class: studentClass,
                        termlyResults: [{ term, session, results }]
                    });
                }
            } else {
                // Legacy upsert
                await Student.findOneAndUpdate(
                    { regNumber },
                    { password, name, class: studentClass, results },
                    { upsert: true, new: true }
                );
            }
            affectedClasses.add(studentClass);
            importedCount++;
        }

        for (const className of affectedClasses) {
            await calculateClassRankings(className, term, session);
        }

        res.json({ success: true, message: `Imported ${importedCount} students and recalculated rankings`, count: importedCount });

    } catch (err) {
        res.status(500).json({ message: 'Import failed: ' + err.message });
    }
});

app.post('/api/import-subject-results', uploadMemory.single('csv'), async (req, res) => {
    await connectDB();
    const file = req.file;
    const { subject, term, session } = req.body;

    if (!file) return res.status(400).json({ message: 'No file uploaded' });
    if (!subject) return res.status(400).json({ message: 'Subject is required' });

    try {
        const lines = file.buffer.toString('utf8').split('\n').filter(l => l.trim());
        if (lines.length < 2) return res.status(400).json({ message: 'Invalid CSV or empty data' });

        let updatedCount = 0;
        let notFoundCount = 0;
        const affectedClasses = new Set();

        for (let i = 1; i < lines.length; i++) {
            const values = lines[i].split(',').map(v => v.trim());
            if (values.length < 2) continue;

            const [regNumber, scoreStr] = values;
            const score = parseInt(scoreStr);

            if (!regNumber || isNaN(score) || score < 0) continue;

            const student = await Student.findOne({ regNumber });

            if (student) {
                const grade = calculateGrade(score);

                if (term && session) {
                    let termIdx = student.termlyResults.findIndex(tr => tr.term === term && tr.session === session);
                    if (termIdx === -1) {
                        student.termlyResults.push({ term, session, results: [] });
                        termIdx = student.termlyResults.length - 1;
                    }
                    const existingResIdx = student.termlyResults[termIdx].results.findIndex(r => r.subject === subject);
                    if (existingResIdx !== -1) {
                        student.termlyResults[termIdx].results[existingResIdx].score = score;
                        student.termlyResults[termIdx].results[existingResIdx].grade = grade;
                    } else {
                        student.termlyResults[termIdx].results.push({ subject, score, grade });
                    }
                } else {
                    const existingResultIndex = student.results.findIndex(r => r.subject === subject);
                    if (existingResultIndex !== -1) {
                        student.results[existingResultIndex].score = score;
                        student.results[existingResultIndex].grade = grade;
                    } else {
                        student.results.push({ subject, score, grade });
                    }
                }

                await student.save();
                affectedClasses.add(student.class);
                updatedCount++;
            } else {
                notFoundCount++;
            }
        }

        for (const className of affectedClasses) {
            await calculateClassRankings(className, term, session);
        }

        res.json({
            success: true,
            message: `Successfully updated ${updatedCount} students and recalculated rankings.`,
            updatedCount,
            notFoundCount
        });

    } catch (err) {
        res.status(500).json({ success: false, message: 'Import failed: ' + err.message });
    }
});

// Import Students Only from CSV (Bulk Import)
app.post('/api/import-students', uploadMemory.single('csv'), async (req, res) => {
    await connectDB();
    const file = req.file;
    if (!file) return res.status(400).json({ message: 'No file uploaded' });

    try {
        const lines = file.buffer.toString('utf8').split('\n').filter(l => l.trim());
        if (lines.length < 2) return res.status(400).json({ message: 'Invalid CSV or empty data' });

        let importedCount = 0;
        const affectedClasses = new Set();
        // Start from index 1 to skip headers
        for (let i = 1; i < lines.length; i++) {
            // Simply split by comma (assuming no commas in the values like names for a basic CSV)
            const values = lines[i].split(',').map(v => v.trim());
            // Need at least 4 fields: RegNumber, Password, Name, Class
            if (values.length < 4) continue;

            const [regNumber, password, name, studentClass] = values;

            if (!regNumber || !password || !name || !studentClass) continue;

            // Upsert student with basic info, leaving results empty if new
            // We use $setOnInsert for results so we don't overwrite existing results
            await Student.findOneAndUpdate(
                { regNumber },
                {
                    $set: { password, name, class: studentClass },
                    $setOnInsert: { results: [] }
                },
                { upsert: true, new: true }
            );
            affectedClasses.add(studentClass);
            importedCount++;
        }

        // Recalculate rankings for all affected classes
        for (const className of affectedClasses) {
            await calculateClassRankings(className);
        }

        res.json({ success: true, message: `Successfully imported ${importedCount} students and recalculated rankings for ${affectedClasses.size} classes`, count: importedCount });

    } catch (err) {
        res.status(500).json({ success: false, message: 'Import failed: ' + err.message });
    }
});

// --- Contact API ---
app.get('/api/contacts', async (req, res) => {
    await connectDB();
    try {
        const contacts = await Contact.find().sort({ date: -1 });
        res.json(contacts);
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.delete('/api/contacts/:id', async (req, res) => {
    await connectDB();
    try {
        await Contact.deleteOne({ id: req.params.id });
        res.json({ success: true, message: 'Deleted' });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/contact', async (req, res) => {
    await connectDB();
    const { name, email, message } = req.body;
    try {
        const newContact = new Contact({
            id: Date.now(),
            name, email, message
        });
        await newContact.save();

        // Email logic (Wrapped in try-catch so it doesn't fail the request if email fails)
        try {
            const config = await Config.findOne();
            if (config && config.contact && config.contact.email) {
                const transporter = nodemailer.createTransport({
                    service: 'gmail',
                    auth: {
                        user: "gbsssjereutme@gmail.com",
                        pass: "nuiosqrdlfaxtdos",
                    },
                });

                const mailOptions = {
                    from: "gbsssjereutme@gmail.com",
                    to: config.contact.email,
                    subject: `New Contact Message from ${name}`,
                    text: `You have a new message from ${name} (${email}):\n\n${message}`
                };

                await transporter.sendMail(mailOptions);
            }
        } catch (emailErr) {
            console.error("Email notification failed:", emailErr.message);
            // We intentionally swallow this error so the user still gets a success message for the DB save
        }

        res.json({ success: true, message: 'Message stored' });
    } catch (err) {
        console.error("Contact save error:", err);
        res.status(500).json({ message: 'Error saving message' });
    }
});

// --- Assignments API ---
app.get('/api/assignments', async (req, res) => {
    await connectDB();
    const { studentClass } = req.query;
    try {
        const query = studentClass ? { class: studentClass } : {};
        const assignments = await Assignment.find(query).sort({ createdAt: -1 });
        res.json(assignments);
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/assignments', async (req, res) => {
    await connectDB();
    try {
        const newAssignment = new Assignment({
            id: Date.now(),
            ...req.body
        });
        await newAssignment.save();
        res.json({ success: true, assignment: newAssignment });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.delete('/api/assignments/:id', async (req, res) => {
    await connectDB();
    try {
        await Assignment.deleteOne({ id: req.params.id });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

// --- CBT API ---
// Helper to shuffle array (Fisher-Yates)
const shuffleArray = (array) => {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
};

// Helper to shuffle exam questions and options
const shuffleExam = (exam) => {
    const examObj = exam.toObject(); // Convert Mongoose doc to plain object

    // 1. Shuffle Questions
    if (examObj.questions && examObj.questions.length > 0) {
        examObj.questions = shuffleArray(examObj.questions);

        // 2. Shuffle Options within each question
        examObj.questions = examObj.questions.map(q => {
            if (!q.options || q.options.length === 0) return q;

            // Store original index to track correct answer
            const optionsWithIndex = q.options.map((opt, idx) => ({
                text: opt,
                originalIndex: idx
            }));

            // Shuffle options
            const shuffledOptions = shuffleArray(optionsWithIndex);

            // Find new index of the correct answer
            // q.correct is the original index of the correct answer
            const newCorrectIndex = shuffledOptions.findIndex(item => item.originalIndex === q.correct);

            return {
                ...q,
                options: shuffledOptions.map(item => item.text),
                correct: newCorrectIndex
            };
        });
    }
    return examObj;
};

app.get('/api/cbt', async (req, res) => {
    await connectDB();
    const { studentClass } = req.query;
    try {
        const query = studentClass ? { class: studentClass } : {};
        const exams = await CBTExam.find(query).sort({ createdAt: -1 });

        // Shuffle questions and options for each exam
        const shuffledExams = exams.map(exam => shuffleExam(exam));

        res.json(shuffledExams);
    } catch (err) {
        console.error("Error fetching CBT:", err);
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/cbt', async (req, res) => {
    await connectDB();
    try {
        console.log('Received CBT Exam:', JSON.stringify(req.body, null, 2));
        const newExam = new CBTExam({
            id: Date.now(),
            ...req.body
        });
        await newExam.save();
        res.json({ success: true, exam: newExam });
    } catch (err) {
        console.error('Error saving exam:', err);
        res.status(500).json({ success: false, message: 'Error saving exam: ' + err.message });
    }
});

app.delete('/api/cbt/:id', async (req, res) => {
    await connectDB();
    try {
        await CBTExam.deleteOne({ id: req.params.id });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/import-questions', uploadMemory.single('file'), async (req, res) => {
    await connectDB();
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

    try {
        console.log(`Processing file from memory buffer (size: ${req.file.size} bytes)`);
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });

        if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            throw new Error('Invalid Excel/CSV file: No sheets found');
        }

        const sheetName = workbook.SheetNames[0];
        const data = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);

        console.log(`Extracted ${data.length} rows from sheet: ${sheetName}`);

        if (!data || data.length === 0) {
            throw new Error('The uploaded file is empty or could not be parsed.');
        }

        // Validate headers (optional but good for debugging)
        const firstRow = data[0];
        const requiredHeaders = ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct Answer'];
        // loosely check if at least 'Question' exists
        if (!('Question' in firstRow)) {
            console.warn('Warning: "Question" column not found in first row. Headers found:', Object.keys(firstRow));
        }

        const questions = data.map((row, index) => {
            // Flexible column matching
            const questionText = row['Question'] || row['question'] || '';

            // Find the "Correct Answer" column dynamically
            const rowKeys = Object.keys(row);
            const correctKey = rowKeys.find(k => {
                const lower = k.toLowerCase();
                return lower.includes('correct') || lower === 'answer' || lower === 'ans';
            });

            const correctValue = (correctKey ? row[correctKey] : '').toString().trim();

            if (index < 3) {
                console.log(`[Import Debug] Row ${index + 1}: Found Correct Key="${correctKey}", Value="${correctValue}"`);
            }

            const correctCharUpper = correctValue.toUpperCase();
            let correctIndex = -1;

            // 1. Exact A-D
            if (['A', 'B', 'C', 'D'].includes(correctCharUpper)) {
                correctIndex = ['A', 'B', 'C', 'D'].indexOf(correctCharUpper);
            }
            // 2. "Option A", "Option B" (Case insensitive)
            else if (correctCharUpper.startsWith("OPTION ") && ["A", "B", "C", "D"].includes(correctCharUpper.split(" ")[1])) {
                correctIndex = ['A', 'B', 'C', 'D'].indexOf(correctCharUpper.split(" ")[1]);
            }
            // 3. "A.", "B)", "A " (Case insensitive)
            else if (/^[A-D][.)]?$/.test(correctCharUpper)) {
                correctIndex = ['A', 'B', 'C', 'D'].indexOf(correctCharUpper.charAt(0));
            }
            // 3.5 "Answer is B", "The answer is A"
            else if (/ANSWER IS [A-D]/.test(correctCharUpper)) {
                const match = correctCharUpper.match(/ANSWER IS ([A-D])/);
                if (match) correctIndex = ['A', 'B', 'C', 'D'].indexOf(match[1]);
            }
            // 4. Numeric 1-4
            else if (!isNaN(parseInt(correctValue))) {
                const val = parseInt(correctValue);
                if (val >= 1 && val <= 4) correctIndex = val - 1;
            }

            const options = [
                (row['Option A'] || row['option a'] || '').toString().trim(),
                (row['Option B'] || row['option b'] || '').toString().trim(),
                (row['Option C'] || row['option c'] || '').toString().trim(),
                (row['Option D'] || row['option d'] || '').toString().trim()
            ];

            // Match by text (case-insensitive)
            if (correctIndex === -1 && correctValue !== '') {
                const lowerCorrect = correctValue.toLowerCase();
                const foundIndex = options.findIndex(opt => opt.toLowerCase() === lowerCorrect);
                if (foundIndex !== -1) {
                    correctIndex = foundIndex;
                }
            }

            // Fallback: Default to 0 (Option A) if invalid, but log warning
            if (correctIndex < 0 || correctIndex > 3) {
                console.warn(`Row ${index + 1}: Invalid correct answer "${correctValue}". Defaulting to Option A.`);
                correctIndex = 0;
            }

            return {
                question: questionText,
                options,
                correct: correctIndex
            };
        }).filter(q => q.question && q.question.trim() !== '');

        if (questions.length === 0) {
            throw new Error('No valid questions found. Please check column headers (Question, Option A, Option B, Option C, Option D, Correct Answer).');
        }

        // No file cleanup needed for memory storage

        console.log(`Successfully parsed ${questions.length} questions.`);
        res.json({ success: true, questions });

    } catch (err) {
        console.error('CBT Import Error:', err);
        // No file cleanup needed on error either

        res.status(500).json({
            success: false,
            message: 'Import failed: ' + err.message,
            details: err.stack
        });
    }
});

// Export Results
app.get('/api/export-cbt-results/:examId', async (req, res) => {
    try {
        const examId = parseInt(req.params.examId);
        const exam = await CBTExam.findOne({ id: examId });
        if (!exam) return res.status(404).send('Exam not found');

        const submissions = await Submission.find({ type: 'cbt', referenceId: examId });
        // Fetch specific students or all for lookup
        // Doing loop might be slow if many, but ok for now
        const reportData = [];
        for (const sub of submissions) {
            const student = await Student.findOne({ regNumber: sub.studentReg }) || {};
            reportData.push({
                'Reg Number': sub.studentReg,
                'Name': student.name || 'Unknown',
                'Class': student.class || 'Unknown',
                'Score': sub.score,
                'Total': sub.total,
                'Percentage': ((sub.score / sub.total) * 100).toFixed(2) + '%',
                'Date': new Date(sub.submittedAt).toLocaleString()
            });
        }

        if (reportData.length === 0) return res.status(404).send('No data');

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(reportData);
        XLSX.utils.book_append_sheet(wb, ws, "Results");
        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

        res.setHeader('Content-Disposition', `attachment; filename="Result_${exam.title.replace(/[^a-z0-9]/gi, '_')}.xlsx"`);
        res.send(buffer);
    } catch (err) {
        res.status(500).send('Error');
    }
});

// --- Submissions ---
app.post('/api/submissions', async (req, res) => {
    try {
        const newSub = new Submission({
            id: Date.now(),
            ...req.body
        });
        await newSub.save();
        res.json({ success: true, submission: newSub });
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.get('/api/submissions/:regNumber', async (req, res) => {
    try {
        const subs = await Submission.find({ studentReg: req.params.regNumber });
        res.json(subs);
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.get('/api/submissions', async (req, res) => {
    try {
        const subs = await Submission.find().sort({ submittedAt: -1 });
        res.json(subs);
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.delete('/api/submissions/:id', async (req, res) => {
    try {
        const { id } = req.params;
        let result = null;

        // Try deleting by MongoDB _id first if it looks like one
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            result = await Submission.findByIdAndDelete(id);
        }

        // If not found or not an ObjectId, try custom numeric 'id'
        if (!result && !isNaN(id)) {
            result = await Submission.findOneAndDelete({ id: parseInt(id) });
        }

        if (result) {
            res.json({ success: true, message: 'Deleted' });
        } else {
            res.status(404).json({ success: false, message: 'Submission not found' });
        }
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

// Config
app.get('/api/config', async (req, res) => {
    try {
        const config = await Config.findOne();
        res.json(config || {}); // Frontend expects object
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

app.post('/api/config', async (req, res) => {
    try {
        // Upsert singleton config
        // If we don't have an ID, we assume the first one.
        const existing = await Config.findOne();
        if (existing) {
            Object.assign(existing, req.body);
            await existing.save();
            res.json({ success: true, config: existing });
        } else {
            const newConfig = new Config(req.body);
            await newConfig.save();
            res.json({ success: true, config: newConfig });
        }
    } catch (err) {
        res.status(500).json({ message: 'Error' });
    }
});

// --- Admission PINs API ---
app.get('/api/admission-pins', async (req, res) => {
    try {
        const pins = await AdmissionPin.find().sort({ createdAt: -1 });
        res.json(pins);
    } catch (err) {
        res.status(500).json({ success: false, message: 'Error fetching pins' });
    }
});

app.post('/api/admission-pins', async (req, res) => {
    const { count, candidateName } = req.body;
    try {
        const generatedPins = [];
        const numToGenerate = count || 1;

        for (let i = 0; i < numToGenerate; i++) {
            // Generate a random 6-digit PIN
            const code = Math.floor(100000 + Math.random() * 900000).toString();
            const newPin = new AdmissionPin({
                code,
                candidateName: candidateName || ''
            });
            await newPin.save();
            generatedPins.push(newPin);
        }

        res.json({ success: true, pins: generatedPins });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Error generating pins: ' + err.message });
    }
});

app.post('/api/admission-pins/validate', async (req, res) => {
    const { code } = req.body;
    try {
        const pin = await AdmissionPin.findOne({ code });
        if (!pin) {
            return res.status(404).json({ success: false, message: 'Invalid PIN' });
        }
        if (pin.isUsed) {
            return res.status(400).json({ success: false, message: 'PIN already used' });
        }

        // Mark as used when validated
        pin.isUsed = true;
        await pin.save();

        res.json({ success: true, pin });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Validation error' });
    }
});

app.delete('/api/admission-pins/:id', async (req, res) => {
    try {
        await AdmissionPin.findByIdAndDelete(req.params.id);
        res.json({ success: true, message: 'PIN deleted' });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Delete failed' });
    }
});

app.post('/api/upload', (req, res) => {
    upload.single('image')(req, res, (err) => {
        if (err) {
            console.error("Generic Upload Error:", err);
            return res.status(500).json({ success: false, message: 'Upload failed: ' + err.message });
        }
        if (!req.file) return res.status(400).json({ message: 'No file' });
        const imageUrl = isCloudinaryConfigured ? req.file.path : `/uploads/${req.file.filename}`;
        res.json({ success: true, url: imageUrl });
    });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('GLOBAL ERROR HANDLER:', err);
    res.status(500).json({
        success: false,
        message: 'Internal Server Error',
        error: err.message
    });
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
}

module.exports = app;
