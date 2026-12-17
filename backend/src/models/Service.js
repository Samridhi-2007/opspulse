const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    url: {
      type: String,
      required: true,
      trim: true,
    },
    checkIntervalSeconds: {
      type: Number,
      default: 60,
      min: 10,
      max: 86400,
    },
    timeoutMs: {
      type: Number,
      default: 5000,
      min: 1000,
      max: 120000,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    currentStatus: {
      type: String,
      enum: ['UNKNOWN', 'UP', 'DOWN'],
      default: 'UNKNOWN',
    },
    lastCheckedAt: {
      type: Date,
      default: null,
    },
    lastResponseTimeMs: {
      type: Number,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

const Service = mongoose.model('Service', serviceSchema);

module.exports = Service;
