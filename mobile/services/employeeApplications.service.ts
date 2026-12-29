import apiClient from './api';

export interface ApplicationQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  commission_status?: string;
  category?: string;
  member_id?: string;
  scope?: string;
}

export interface ApplicationPage {
  list: any[];
  total: number;
}

// The server lets a query run for up to 45 seconds, so the app's usual 15 is too short here
const TIMEOUT_MS = 50000;

const get = async (params: ApplicationQuery) => {
  try {
    return await apiClient.get('/applications', { params, timeout: TIMEOUT_MS });
  } catch (err: any) {
    // One more try after a dropped connection or a gateway error; not after a timeout, which already took long
    const status = err?.response?.status;
    const dropped = !err?.response && err?.code === 'ERR_NETWORK';
    if (!dropped && ![502, 503, 504].includes(status)) throw err;
    return apiClient.get('/applications', { params, timeout: TIMEOUT_MS });
  }
};

/** What went wrong, in words the employee can act on or report. */
export const describeLoadError = (err: any): string => {
  const status = err?.response?.status;
  if (typeof err?.response?.data?.message === 'string') return err.response.data.message;
  if (status) return `The server could not load applications (error ${status}). Please try again.`;
  if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT') return 'The server is taking too long to respond. Please try again.';
  if (err?.code === 'ERR_NETWORK') return 'Could not reach the server. Please check your internet connection.';
  return `Failed to load applications${err?.message ? `: ${err.message}` : ''}`;
};

/**
 * One page of the signed-in employee's applications; the server limits the list to their own.
 * Unlike the partner app this does not add rows from GET /leads: that list is not limited to the employee's own leads.
 */
export const fetchOwnApplications = async (query: ApplicationQuery): Promise<ApplicationPage> => {
  const { data } = await get(query);
  const list: any[] = Array.isArray(data?.data) ? data.data : [];
  return { list, total: Number(data?.pagination?.total ?? list.length) };
};
