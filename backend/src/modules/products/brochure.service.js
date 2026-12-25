/**
 * PDF brochure of an insurance policy. The S3 key is stored on the product; readers get a signed link.
 */
const s3Service = require('../../services/aws/s3.service.js');
const logger = require('../../config/logger');

const BROCHURE_FOLDER = 'products/brochures';
const LINK_SECONDS = 24 * 60 * 60; // product lists stay open for a working day

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode });

/** Reads the product form: `image` stays in req.file, the PDF is put in req.brochureFile. */
const productUpload = [
  s3Service.upload.fields([{ name: 'image', maxCount: 1 }, { name: 'brochure', maxCount: 1 }]),
  (req, res, next) => {
    req.file = req.files?.image?.[0];
    req.brochureFile = req.files?.brochure?.[0];
    next();
  }
];

/**
 * Uploads or removes the brochure and returns the columns to save: [column, value, cast].
 * Empty when the request does not change the brochure. A key in the request body is never used:
 * it would give a signed link to any file in the bucket.
 */
const brochureColumns = async (req) => {
  const file = req.brochureFile;
  if (file) {
    // Multer reads file names as latin1
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').split(/[/\\]/).pop().slice(-255);
    if (file.mimetype !== 'application/pdf' || !/\.pdf$/i.test(name) || !file.buffer.subarray(0, 1024).includes('%PDF-')) {
      throw fail('The brochure must be a PDF file', 400);
    }
    if (!process.env.AWS_S3_BUCKET) throw fail('File storage is not configured, so the brochure could not be saved', 503);
    const { key } = await s3Service.uploadToS3(file.buffer, 'brochure.pdf', BROCHURE_FOLDER);
    return [['brochure_key', key, ''], ['brochure_name', name, '']];
  }
  if (String(req.body?.remove_brochure) === 'true') return [['brochure_key', null, ''], ['brochure_name', null, '']];
  return [];
};

/** Replaces the stored key of a product row with a link that opens the PDF. */
const withBrochureUrl = async (product) => {
  const { brochure_key: key, ...rest } = product;
  rest.brochure_url = null;
  if (key && String(key).startsWith(`${BROCHURE_FOLDER}/`)) {
    try {
      rest.brochure_url = await s3Service.getSignedDownloadUrl(key, LINK_SECONDS);
    } catch (err) {
      logger.warn(`Brochure link of product ${product.id} could not be created: ${err.message}`);
    }
  }
  return rest;
};

module.exports = { productUpload, brochureColumns, withBrochureUrl };
