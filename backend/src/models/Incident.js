const mongoose = require('mongoose');

const incidentSchema = new mongoose.Schema({
  serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
  status: { type: String, enum: ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'], required: true, default: 'OPEN' },
  active: { type: Boolean, default: true, required: true },
  startedAt: { type: Date, required: true, default: Date.now },
  resolvedAt: { type: Date, default: null },
  acknowledgedAt: { type: Date, default: null },
  latestError: { type: String, default: null },
}, { timestamps: true });

incidentSchema.index({ serviceId: 1, active: 1 }, { unique: true, partialFilterExpression: { active: true } });
incidentSchema.index({ status: 1, startedAt: -1 });
module.exports = mongoose.model('Incident', incidentSchema);
