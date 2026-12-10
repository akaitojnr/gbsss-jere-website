const mongoose = require('mongoose');

const sessionBackupSchema = new mongoose.Schema({
    session: { type: String, required: true },
    nextSession: { type: String, required: true },
    note: { type: String, default: '' },
    summary: {
        totalStudentsBackedUp: { type: Number, default: 0 },
        graduatingCount: { type: Number, default: 0 },
        promotedCount: { type: Number, default: 0 },
        ss1ToSs2Count: { type: Number, default: 0 },
        ss2ToSs3Count: { type: Number, default: 0 },
        legacyMigratedCount: { type: Number, default: 0 }
    },
    graduatingStudents: { type: Array, default: [] },
    sessionResults: { type: Array, default: [] }
}, { timestamps: true });

module.exports = mongoose.model('SessionBackup', sessionBackupSchema);
