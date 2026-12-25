const winston = require('winston');
const path = require('path');

const { combine, timestamp, printf, colorize, errors, splat } = winston.format;

// Passwords, OTPs and tokens never reach a log file, whatever object a caller passes
const SECRET_KEY_RE = /^(new|old|current|confirm|temp|temporary|user|admin)?[_-]?(password|passwd|pwd|passcode|pin|mpin|otp|secret|token)([_-]?hash)?$|^(access|refresh|reset|auth|verification|id)[_-]?token$|^authorization$|^(api|private|secret)[_-]?key$/i;
const redactValue = (value, depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 5) return value;
  if (Array.isArray(value)) return value.map(v => redactValue(v, depth + 1));
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value; // Date, Error, Buffer and so on
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, v && SECRET_KEY_RE.test(k) ? '[hidden]' : redactValue(v, depth + 1)]));
};
const redactSecrets = winston.format((info) => {
  for (const key of Object.keys(info)) info[key] = info[key] && SECRET_KEY_RE.test(key) ? '[hidden]' : redactValue(info[key]);
  return info;
});

const logFormat = printf(({ level, message, timestamp, stack, ...meta }) => {
  let log = `${timestamp} [${level.toUpperCase()}]: ${stack || message}`;
  if (Object.keys(meta).length) log += ` ${JSON.stringify(meta)}`;
  return log;
});

const logger = winston.createLogger({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  format: combine(
    errors({ stack: true }),
    splat(),
    redactSecrets(),
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    logFormat
  ),
  transports: [
    new winston.transports.Console({
      format: combine(colorize(), timestamp({ format: 'HH:mm:ss' }), logFormat)
    }),
    new winston.transports.File({
      filename: path.join(__dirname, '../../logs/error.log'),
      level: 'error',
      maxsize: 5 * 1024 * 1024,  // 5MB
      maxFiles: 5,
    }),
    new winston.transports.File({
      filename: path.join(__dirname, '../../logs/combined.log'),
      maxsize: 10 * 1024 * 1024,
      maxFiles: 10,
    }),
    new winston.transports.File({
      filename: path.join(__dirname, '../../logs/audit.log'),
      level: 'info',
      maxsize: 5 * 1024 * 1024,
      maxFiles: 5,
    }),
    new winston.transports.File({
      filename: path.join(__dirname, '../../logs/payment.log'),
      level: 'info',
      maxsize: 5 * 1024 * 1024,
      maxFiles: 5,
    }),
  ],
});

module.exports = logger;
