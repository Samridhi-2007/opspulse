const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, trim: true, lowercase: true, unique: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['Admin', 'Viewer'], required: true, default: 'Viewer' },
  tokenVersion: { type: Number, default: 0, select: false },
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
