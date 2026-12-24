/**
 * Like Promise.all(items.map(fn)), but runs at most `limit` calls at a time.
 * Use it when fn queries the database, so one request cannot take the whole pool.
 * Results keep the order of `items`; the first rejection rejects the whole call.
 */
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

module.exports = { mapWithConcurrency };
