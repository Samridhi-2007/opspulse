const mongoose = require('mongoose');

module.exports = mongoose.model('BootstrapState', new mongoose.Schema({
  _id: { type: String, default: 'admin-bootstrap' },
  completed: { type: Boolean, default: false },
}, { versionKey: false }));
