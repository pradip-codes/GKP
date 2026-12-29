import apiClient from './api';

export interface SupportTicket {
  first_name?: string;
  id: string;
  ticket_number?: string;
  subject: string;
  description: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  category?: string;
  created_at: string;
  updated_at: string;
  replies?: Array<{
    sender: 'admin' | 'partner';
    message: string;
    sent_at: string;
  }>;
}

export const getTickets = async (): Promise<SupportTicket[]> => {
  try {
    const res = await apiClient.get('/support/tickets');
    return res.data?.data || res.data?.tickets || [];
  } catch (err) {
    return [];
  }
};

export const createTicket = async (data: {
  subject: string;
  description: string;
  priority?: string;
  category?: string;
}): Promise<SupportTicket | null> => {
  const res = await apiClient.post('/support/tickets', data);
  return res.data?.data || null;
};

export const getTicketDetail = async (ticketId: string): Promise<SupportTicket | null> => {
  const res = await apiClient.get(`/support/tickets/${ticketId}`);
  return res.data?.data || null;
};

export const addReply = async (ticketId: string, message: string): Promise<boolean> => {
  const res = await apiClient.post(`/support/tickets/${ticketId}/reply`, { message });
  return res.data?.success || false;
};
