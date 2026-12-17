const service = require('./attendance.service');
const { success, error } = require('../../utils/response/response');
const logger = require('../../config/logger');

// POST /api/v1/attendance/check-in
const checkIn = async (req, res) => {
  try {
    const { verification_session_id } = req.body;
    // Derive source strictly from trusted server-side authentication context.
    // Client-supplied body 'source' or headers are ignored to prevent spoofing.
    const source = req.user?.client_type === 'MOBILE' ? 'MOBILE' : 'WEB';

    const result = await service.checkIn({
      verificationSessionId: verification_session_id,
      reqUser: req.user,
      source,
    });
    return success(res, result, 'Attendance Check-In marked successfully');
  } catch (err) {
    logger.error('Attendance Check-In error:', err);
    return error(res, err.message, err.statusCode || 500, err.code || null);
  }
};

// POST /api/v1/attendance/check-out
const checkOut = async (req, res) => {
  try {
    const { verification_session_id } = req.body;
    // Derive source strictly from trusted server-side authentication context.
    const source = req.user?.client_type === 'MOBILE' ? 'MOBILE' : 'WEB';

    const result = await service.checkOut({
      verificationSessionId: verification_session_id,
      reqUser: req.user,
      source,
    });
    return success(res, result, 'Attendance Check-Out marked successfully');
  } catch (err) {
    logger.error('Attendance Check-Out error:', err);
    return error(res, err.message, err.statusCode || 500, err.code || null);
  }
};

// GET /api/v1/attendance/today
const getTodayAttendance = async (req, res) => {
  try {
    const result = await service.getTodayAttendance({ reqUser: req.user });
    return success(res, result, 'Today attendance loaded');
  } catch (err) {
    logger.error('Error fetching today attendance:', err.message);
    return error(res, err.message, err.statusCode || 500);
  }
};

// GET /api/v1/attendance/my-attendance
const getMyAttendance = async (req, res) => {
  try {
    const { month, year, page, limit } = req.query;
    const result = await service.getMyAttendance({
      reqUser: req.user,
      month,
      year,
      page,
      limit,
    });
    return success(res, result, 'Attendance history loaded');
  } catch (err) {
    logger.error('Error fetching attendance history:', err.message);
    return error(res, err.message, err.statusCode || 500);
  }
};

// GET /api/v1/attendance/my-summary
const getMySummary = async (req, res) => {
  try {
    const { month, year } = req.query;
    const result = await service.getMySummary({
      reqUser: req.user,
      month,
      year,
    });
    return success(res, result, 'Attendance monthly summary loaded');
  } catch (err) {
    logger.error('Error fetching attendance summary:', err.message);
    return error(res, err.message, err.statusCode || 500);
  }
};

// POST /api/v1/attendance/tasks
const saveTasks = async (req, res) => {
  try {
    const { tasks } = req.body;
    const result = await service.saveTasks({
      reqUser: req.user,
      tasks,
      ipAddress: req.ip || null,
    });
    return success(res, result, 'Tasks saved successfully');
  } catch (err) {
    logger.error('Error saving tasks:', err.message);
    return error(res, err.message, err.statusCode || 500);
  }
};

// GET /api/v1/attendance/tasks/today
const getTodayTasks = async (req, res) => {
  try {
    const result = await service.getTodayTasks({
      reqUser: req.user,
    });
    return success(res, result, 'Today tasks loaded');
  } catch (err) {
    logger.error('Error fetching today tasks:', err.message);
    return error(res, err.message, err.statusCode || 500);
  }
};

// PATCH /api/v1/attendance/tasks/:taskId
const updateTaskStatus = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { status } = req.body;
    const result = await service.updateTaskStatus({
      reqUser: req.user,
      taskId,
      status,
      ipAddress: req.ip || null,
    });
    return success(res, result, 'Task status updated successfully');
  } catch (err) {
    logger.error('Error updating task status:', err.message);
    return error(res, err.message, err.statusCode || 500);
  }
};

const saveDailyTaskCommitments = async (req, res) => {
  try {
    const result = await service.saveDailyTaskCommitments({
      reqUser: req.user,
      tasks: req.body.tasks,
    });
    return success(res, result, 'Daily commitments saved successfully');
  } catch (err) {
    logger.error('Error saving daily commitments:', err.message);
    return error(res, err.message, err.statusCode || 500);
  }
};

const saveTaskProgress = async (req, res) => {
  try {
    const result = await service.saveTaskProgress({
      reqUser: req.user,
      checkpoint: req.body.checkpoint,
      updates: req.body.updates,
    });
    return success(res, result, 'Task progress submitted successfully');
  } catch (err) {
    logger.error('Error saving task progress:', err.message);
    return error(res, err.message, err.statusCode || 500);
  }
};

module.exports = {
  checkIn,
  checkOut,
  getTodayAttendance,
  getMyAttendance,
  getMySummary,
  saveTasks,
  getTodayTasks,
  updateTaskStatus,
  saveDailyTaskCommitments,
  saveTaskProgress,
};
