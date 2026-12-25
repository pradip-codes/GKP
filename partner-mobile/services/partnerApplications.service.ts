import apiClient from './api';

export interface PartnerApplicationQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  commission_status?: string;
  category?: string;
  member_id?: string;
  scope?: string;
}

export interface PartnerApplicationPage {
  list: any[];
  total: number;
}

const MAX_PAGE = 200; // server maximum per request for /applications
const LEADS_PAGE = 1000; // server maximum per request for /leads
const LEADS_CACHE_MS = 60000;

// The server lets a query run for up to 45 seconds, so the app's usual 15 is too short here
const TIMEOUT_MS = 50000;

const get = async (url: string, params: Record<string, any>) => {
  try {
    return await apiClient.get(url, { params, timeout: TIMEOUT_MS });
  } catch (err: any) {
    // One more try after a dropped connection or a gateway error; not after a timeout, which already took long
    const status = err?.response?.status;
    const dropped = !err?.response && err?.code === 'ERR_NETWORK';
    if (!dropped && ![502, 503, 504].includes(status)) throw err;
    return apiClient.get(url, { params, timeout: TIMEOUT_MS });
  }
};

/** What went wrong, in words the partner can act on or report. */
export const describeLoadError = (err: any): string => {
  const status = err?.response?.status;
  if (typeof err?.response?.data?.message === 'string') return err.response.data.message;
  if (status) return `The server could not load applications (error ${status}). Please try again.`;
  if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT') return 'The server is taking too long to respond. Please try again.';
  if (err?.code === 'ERR_NETWORK') return 'Could not reach the server. Please check your internet connection.';
  return `Failed to load applications${err?.message ? `: ${err.message}` : ''}`;
};

const lower = (value: any) => String(value ?? '').toLowerCase();

/** Every page of a list endpoint. */
const fetchAll = async (url: string, limit: number): Promise<any[]> => {
  const rows: any[] = [];
  for (let page = 1; ; page += 1) {
    const { data } = await get(url, { page, limit });
    const list = Array.isArray(data?.data) ? data.data : [];
    rows.push(...list);
    if (!list.length || rows.length >= Number(data?.pagination?.total ?? 0)) return rows;
  }
};

const leadStatus = (status: any) => {
  const s = lower(status);
  if (['rejected', 'declined'].includes(s)) return 'rejected';
  if (['cancelled', 'canceled'].includes(s)) return 'cancelled';
  if (['approved', 'disbursed'].includes(s)) return 'approved';
  if (['details_submitted', 'submitted', 'confirmed'].includes(s)) return 'details_submitted';
  return 'pending';
};

const leadAsApplication = (lead: any) => ({
  ...lead,
  is_lead: true,
  lead_id: lead.id,
  app_number: lead.lead_number || `LEAD-${String(lead.id).slice(0, 8).toUpperCase()}`,
  customer_mobile: lead.mobile || lead.customer_mobile,
  category: lead.product_category,
  status: leadStatus(lead.status),
  commission_status: 'pending',
  commission_amount: 0,
});

const createdAt = (row: any) => new Date(row.created_at || 0).getTime();
const customerKey = (row: any) => `${String(row.customer_mobile || row.mobile || '').replace(/\D/g, '').slice(-10)}|${row.product_id}`;

/**
 * The applications list does not return lead_id, but each row has its lead's mobile and product. So every
 * application takes away one lead with the same mobile and product: the one created closest to it.
 */
const withoutApplication = (leads: any[], apps: any[]) => {
  const appIds = new Set(apps.map((a) => a.id));
  const linked = new Set(leads.map((l) => l.application_id).filter((id) => id && appIds.has(id)));
  const left = new Map<string, any[]>();
  leads.filter((l) => !linked.has(l.application_id)).forEach((l) => {
    const key = customerKey({ customer_mobile: l.mobile || l.customer_mobile, product_id: l.product_id });
    left.set(key, [...(left.get(key) || []), l]);
  });
  apps.filter((a) => !linked.has(a.id)).forEach((a) => {
    const same = left.get(customerKey(a));
    if (!same?.length) return;
    const gap = (l: any) => Math.abs(createdAt(l) - createdAt(a));
    same.splice(same.indexOf(same.reduce((best, l) => (gap(l) < gap(best) ? l : best))), 1);
  });
  return Array.from(left.values()).flat();
};

let leadsCache: { at: number; rows: Promise<any[]> } | null = null;

/**
 * The account's leads that have no application. Shared for a few seconds, as the page asks several times.
 * `known` is the full applications list when the caller already has it. Requests go one after another to spare the server.
 */
const leadsWithoutApplication = (known?: any[]): Promise<any[]> => {
  if (!leadsCache || Date.now() - leadsCache.at > LEADS_CACHE_MS) {
    const rows = (async () => {
      const leads = await fetchAll('/leads', LEADS_PAGE);
      if (!leads.length) return [];
      return withoutApplication(leads, known || (await fetchAll('/applications', MAX_PAGE))).map(leadAsApplication);
    })();
    const entry = { at: Date.now(), rows };
    leadsCache = entry;
    rows.catch(() => { if (leadsCache === entry) leadsCache = null; });
  }
  return leadsCache.rows;
};

export const clearPartnerLeadsCache = () => { leadsCache = null; };

/** Same filters as the server applies to applications. */
const leadMatches = (lead: any, q: PartnerApplicationQuery) => {
  if (q.status && lead.status !== q.status) return false;
  if (q.commission_status && q.commission_status !== 'pending') return false;
  if (q.member_id && lead.partner_id !== q.member_id && lead.created_by !== q.member_id) return false;
  if (q.search) {
    const text = lower(q.search);
    const fields = [lead.app_number, lead.customer_name, lead.customer_mobile, lead.pan_number, lead.product_name, lead.bank_name];
    if (!fields.some((f) => lower(f).includes(text))) return false;
  }
  if (q.category) {
    const category = lower(lead.category);
    const words: Record<string, string[]> = { personal_loan: ['loan', 'personal'], business_loan: ['business'], insurance: ['insurance'], utility: ['utilit', 'recharge'] };
    if (!(words[q.category] || [q.category]).some((w) => category.includes(w))) return false;
  }
  return true;
};

/**
 * Applications of the signed-in partner and team, including customers who are still only a lead
 * (they applied through a share link or landing page).
 * A server that adds those leads itself says so with `includes_leads`; for an older one they are added here.
 * `onFirst` gets the applications as soon as they arrive, before the leads are added.
 */
export const fetchPartnerApplications = async (
  query: PartnerApplicationQuery,
  onFirst?: (page: PartnerApplicationPage) => void,
): Promise<PartnerApplicationPage> => {
  const { page = 1, limit = 15, ...filters } = query;
  const request = async (p: number, l: number) => {
    const { data } = await get('/applications', { ...filters, page: p, limit: l, include_leads: 'true' });
    const list: any[] = Array.isArray(data?.data) ? data.data : [];
    return { list, total: Number(data?.pagination?.total ?? list.length), complete: data?.includes_leads === true };
  };

  const first = await request(page, limit);
  if (first.complete || filters.scope) return first;
  if (first.list.length) onFirst?.(first);
  const isWholeList = !Object.values(filters).some(Boolean) && first.list.length === first.total;

  let leads: any[];
  try {
    leads = (await leadsWithoutApplication(isWholeList ? first.list : undefined)).filter((l) => leadMatches(l, filters));
  } catch (err: any) {
    console.warn('Could not load leads for the applications list:', err?.message || err);
    return first;
  }
  if (!leads.length) return first;

  // Newest first across both lists: take enough applications to fill every page up to this one
  const end = page * limit;
  const apps = page === 1 ? [...first.list] : [];
  for (let p = 1; page > 1 && apps.length < Math.min(end, first.total); p += 1) {
    const next = await request(p, MAX_PAGE);
    if (!next.list.length) break;
    apps.push(...next.list);
  }
  const merged = [...apps, ...leads].sort((a, b) => createdAt(b) - createdAt(a));
  return { list: merged.slice(end - limit, end), total: first.total + leads.length };
};
