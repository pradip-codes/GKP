/** Small request helpers shared by the Senior HR attendance and payroll routes. */
const { success, error } = require('../../utils/response/response');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);
const uuidParam = (req, res, next, id) => (isUuid(id) ? next() : error(res, 'Invalid id', 400));

/** Runs an async handler. A refusal (4xx) is answered directly; it is not a server error and is not logged as one. */
const handle = (handler) => async (req, res, next) => {
  try {
    return await handler(req, res);
  } catch (err) {
    return err.statusCode >= 400 && err.statusCode < 500 ? error(res, err.message, err.statusCode) : next(err);
  }
};
const read = (getData) => handle(async (req, res) => success(res, await getData(req)));
/** The handler returns { message, ...data }. */
const write = (change) => handle(async (req, res) => {
  const { message, ...data } = await change(req);
  return success(res, data, message);
});
/** The handler returns { buffer, filename, contentType }. */
const file = (create) => handle(async (req, res) => {
  const { buffer, filename, contentType } = await create(req);
  res.set({ 'Content-Type': contentType, 'Content-Disposition': `attachment; filename="${filename}"` });
  return res.send(buffer);
});

module.exports = { isUuid, uuidParam, read, write, file };
