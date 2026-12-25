import { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';

/**
 * Loads one Senior HR endpoint and keeps the previous data on screen while the next request runs.
 * path: relative to /senior-hr. refreshMs: reload interval, paused while the browser tab is hidden.
 */
export function useSeniorHr(path, refreshMs = 0) {
  const [state, setState] = useState({ path: null, data: null, error: '' });
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((n) => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    api.get(`/senior-hr${path}`, { signal: controller.signal, skipLoader: true })
      .then((res) => { if (!controller.signal.aborted) setState({ path, data: res.data.data, error: '' }); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const error = err.response?.data?.message || err.message || 'Could not load this information.';
        // Figures of another filter must not stay next to an error
        setState((s) => ({ path, data: s.path === path ? s.data : null, error }));
      });
    return () => controller.abort();
  }, [path, reloads]);

  useEffect(() => {
    if (!refreshMs) return undefined;
    const timer = setInterval(() => { if (!document.hidden) reload(); }, refreshMs);
    return () => clearInterval(timer);
  }, [refreshMs, reload]);

  return { data: state.data, error: state.error, loading: state.path !== path, loadedPath: state.path, reload };
}

const messageOf = async (err) => {
  let body = err.response?.data;
  // A failed download carries its JSON error inside a Blob
  if (body instanceof Blob) { try { body = JSON.parse(await body.text()); } catch { body = null; } }
  return body?.message || err.message || 'Something went wrong. Please try again.';
};

const request = async (config) => {
  try {
    return (await api.request({ ...config, url: `/senior-hr${config.url}`, skipLoader: true })).data;
  } catch (err) {
    throw new Error(await messageOf(err), { cause: err });
  }
};

// All of these throw an Error with a readable message
/** Sends a change and returns the server's confirmation text. */
export const sendSeniorHr = async (path, body = {}) => (await request({ url: path, method: 'post', data: body })).message || 'Saved';
/** Sends a change and returns the data of the answer. */
export const sendSeniorHrData = async (path, body) => (await request({ url: path, method: 'post', data: body })).data;
/** Loads data once, for example just before a dialog opens. */
export const loadSeniorHr = async (path) => (await request({ url: path, method: 'get' })).data;

const fileUrl = async (path) => URL.createObjectURL(await request({ url: path, method: 'get', responseType: 'blob' }));

/** Opens a PDF in a new tab. The tab is opened first, because browsers block one that opens after a wait. */
export async function openSeniorHrPdf(path) {
  const tab = window.open('', '_blank');
  if (!tab) throw new Error('The browser blocked the new tab. Use Download instead.');
  try {
    const url = await fileUrl(path);
    tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    tab.close();
    throw err;
  }
}

export async function downloadSeniorHr(path, filename) {
  const url = await fileUrl(path);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** '?a=1&b=2' without the empty values. */
export const toQuery = (values) => {
  const params = new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  const text = params.toString();
  return text ? `?${text}` : '';
};

// ── Labels and formats shared by the Senior HR pages ──
export const ATTENDANCE = {
  PRESENT: { label: 'Present', tone: 'good' },
  LATE: { label: 'Late', tone: 'warn' },
  HALF_DAY: { label: 'Half day', tone: 'warn' },
  LEAVE: { label: 'On leave', tone: 'info' },
  ABSENT: { label: 'Absent', tone: 'bad' },
  NOT_MARKED: { label: 'Not checked in', tone: 'none' },
};
export const KYC = {
  COMPLETE: { label: 'Complete', tone: 'good' },
  APPROVED: { label: 'Approved', tone: 'good' },
  UNDER_REVIEW: { label: 'Under review', tone: 'info' },
  PENDING: { label: 'Pending', tone: 'warn' },
  NOT_UPLOADED: { label: 'Not uploaded', tone: 'warn' },
  REJECTED: { label: 'Rejected', tone: 'bad' },
};
export const STAFF_STATUS = {
  ACTIVE: { label: 'Active', tone: 'good' },
  ONBOARDING: { label: 'Onboarding', tone: 'info' },
  INACTIVE: { label: 'Inactive', tone: 'none' },
  TERMINATED: { label: 'Left', tone: 'none' },
};

export const branchLabel = (branches, value) => branches?.find((b) => b.value === (value || 'NOT_SET'))?.label || value || 'Not set';
/** Today in India as 'YYYY-MM-DD'. */
export const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const formatNumber = (n) => Number(n || 0).toLocaleString('en-IN');
export const formatTime = (v) => (v ? new Date(v).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '');
/** date: 'YYYY-MM-DD'. Read as UTC so the day never shifts with the viewer's time zone. */
export const formatDate = (date, options = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  (date ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', ...options }) : '');
export const initialsOf = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
