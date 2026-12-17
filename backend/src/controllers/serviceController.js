const Service = require('../models/Service');
const HealthCheck = require('../models/HealthCheck');
const Incident = require('../models/Incident');
const { runHealthCheck } = require('../services/monitoringService');
const { validateAndResolveUrl } = require('../services/urlSafety');

const editableFields = [
  'name',
  'url',
  'checkIntervalSeconds',
  'timeoutMs',
  'isActive',
];

const handleError = (res, error) => {
  if (error.statusCode === 400 || error.message?.includes('URL') || error.message?.includes('destinations')) {
    return res.status(400).json({ success: false, message: error.message });
  }
  if (error.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid service ID.',
    });
  }

  if (error.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: 'Service validation failed.',
      errors: Object.values(error.errors).map((item) => item.message),
    });
  }

  return res.status(500).json({
    success: false,
    message: 'An unexpected error occurred while processing the service request.',
  });
};

const getServices = async (req, res) => {
  try {
    const services = await Service.find().sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: services.length,
      data: services,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

const getServiceById = async (req, res) => {
  try {
    const service = await Service.findById(req.params.id);

    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Service not found.',
      });
    }

    return res.status(200).json({
      success: true,
      data: service,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

const createService = async (req, res) => {
  try {
    const body = req.body || {};
    const { name, url, checkIntervalSeconds, timeoutMs, isActive } = body;

    if (typeof name !== 'string' || !name.trim() || typeof url !== 'string' || !url.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Both name and URL are required.',
      });
    }

    for (const field of ['checkIntervalSeconds', 'timeoutMs']) {
      if (Object.prototype.hasOwnProperty.call(body, field) &&
          (typeof body[field] !== 'number' || !Number.isFinite(body[field]))) {
        return res.status(400).json({
          success: false,
          message: `${field} must be a finite number.`,
        });
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, 'isActive') && typeof isActive !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'isActive must be a boolean.',
      });
    }

    try { await validateAndResolveUrl(url.trim()); }
    catch (error) { error.statusCode = 400; throw error; }
    const serviceData = {
      name: name.trim(),
      url: url.trim(),
    };
    for (const field of ['checkIntervalSeconds', 'timeoutMs', 'isActive']) {
      if (Object.prototype.hasOwnProperty.call(body, field)) serviceData[field] = body[field];
    }

    const service = await Service.create(serviceData);
    runHealthCheck(service).catch(() => {});

    return res.status(201).json({
      success: true,
      message: 'Service created successfully.',
      data: service,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

const updateService = async (req, res) => {
  try {
    const updates = {};
    const body = req.body || {};

    for (const field of editableFields) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        updates[field] = body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid fields provided for update.',
      });
    }

    if (('name' in updates && (typeof updates.name !== 'string' || !updates.name.trim())) ||
        ('url' in updates && (typeof updates.url !== 'string' || !updates.url.trim()))) {
      return res.status(400).json({
        success: false,
        message: 'Name and URL must be non-empty strings.',
      });
    }

    if (typeof updates.name === 'string') updates.name = updates.name.trim();
    if (typeof updates.url === 'string') {
      updates.url = updates.url.trim();
      try { await validateAndResolveUrl(updates.url); }
      catch (error) { error.statusCode = 400; throw error; }
    }

    const service = await Service.findByIdAndUpdate(req.params.id, updates, {
      returnDocument: 'after',
      runValidators: true,
    });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Service not found.',
      });
    }

    if (service.isActive && Object.prototype.hasOwnProperty.call(updates, 'url')) {
      runHealthCheck(service).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Service updated successfully.',
      data: service,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

const deleteService = async (req, res) => {
  try {
    const service = await Service.findByIdAndDelete(req.params.id);

    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Service not found.',
      });
    }

    await Promise.all([
      HealthCheck.deleteMany({ serviceId: service._id }),
      Incident.deleteMany({ serviceId: service._id }),
    ]);

    return res.status(200).json({
      success: true,
      message: 'Service deleted successfully.',
      data: service,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = {
  getServices,
  getServiceById,
  createService,
  updateService,
  deleteService,
};
