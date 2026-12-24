const { parentPort } = require('worker_threads');
const rules = require('./faceRules');

// One job at a time, so a morning rush queues here instead of taking every CPU core
let queue = Promise.resolve();
parentPort.on('message', ({ id, job, input }) => {
  queue = queue.then(async () => {
    try {
      parentPort.postMessage({ id, result: await rules[job](input) });
    } catch (err) {
      parentPort.postMessage({ id, error: err.message });
    }
  });
});
