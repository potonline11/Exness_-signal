import scanHandler from './cron/scan.js';

export default async function handler(req, res) {
  return scanHandler(req, res);
}
