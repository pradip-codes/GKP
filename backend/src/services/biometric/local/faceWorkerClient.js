/** Sends jobs to the face worker thread, starting it on first use and again after a crash. */
const path = require('path');
const { Worker } = require('worker_threads');

const JOB_TIMEOUT_MS = 60 * 1000; // includes time spent waiting in the queue; the website gives up at 120 s
let worker = null;
let nextId = 1;
const jobs = new Map();

const stop = (stopped, reason) => {
  if (worker !== stopped) return;
  worker = null;
  for (const { reject, timer } of jobs.values()) {
    clearTimeout(timer);
    reject(new Error(reason));
  }
  jobs.clear();
};

const start = () => {
  const started = new Worker(path.join(__dirname, 'faceWorker.js'));
  started.on('message', ({ id, result, error }) => {
    const job = jobs.get(id);
    if (!job) return; // already timed out
    jobs.delete(id);
    clearTimeout(job.timer);
    if (error) job.reject(new Error(error));
    else job.resolve(result);
  });
  started.on('error', (err) => stop(started, `Face worker crashed: ${err.message}`));
  started.on('exit', (code) => stop(started, `Face worker stopped with code ${code}`));
  started.unref(); // after the listeners, which would otherwise keep the process alive on shutdown
  return started;
};

const runJob = (job, input) => new Promise((resolve, reject) => {
  if (!worker) worker = start();
  const id = nextId++;
  const timer = setTimeout(() => {
    jobs.delete(id);
    reject(new Error('Face check timed out'));
  }, JOB_TIMEOUT_MS);
  jobs.set(id, { resolve, reject, timer });
  worker.postMessage({ id, job, input });
});

module.exports = { runJob };
