// Shared by the application lists and the details modal.
import { CheckCircle2, Clock, XCircle } from 'lucide-react';

export const maskMobileNumber = (mobile) => {
  if (!mobile) return 'N/A';
  const str = String(mobile).trim();
  const digitsOnly = str.replace(/\D/g, '');
  if (digitsOnly.length >= 10) {
    const mainDigits = digitsOnly.slice(-10);
    const visiblePart = mainDigits.slice(0, 5);
    const prefix = str.startsWith('+91') ? '+91 ' : (str.length > 10 ? str.slice(0, str.length - 10) : '');
    return `${prefix}${visiblePart}*****`;
  }
  if (str.length > 5) {
    return str.slice(0, str.length - 5) + '*****';
  }
  return str.replace(/\d/g, '*');
};

export const maskPanNumber = (pan) => {
  if (!pan || String(pan).trim() === '' || String(pan).toUpperCase() === 'N/A' || String(pan).toUpperCase() === 'NA') return 'N/A';
  const str = String(pan).trim();
  if (str.length >= 10) {
    const visiblePart = str.slice(0, 5);
    return `${visiblePart}*****`;
  }
  if (str.length > 5) {
    const visiblePart = str.slice(0, str.length - 5);
    return `${visiblePart}*****`;
  }
  return '*****';
};

export const getStatusBadge = (status) => {
  const s = (status || '').toLowerCase();
  if (s === 'commission_received') {
    return { label: 'Commission Received', bg: '#05966915', color: '#059669', border: '#05966930', icon: CheckCircle2 };
  }
  if (s === 'commission_released') {
    return { label: 'Commission Released', bg: '#06b6d415', color: '#06b6d4', border: '#06b6d430', icon: CheckCircle2 };
  }
  if (s === 'approved' || s === 'disbursed') {
    return { label: 'Approved', bg: '#10b98115', color: '#10b981', border: '#10b98130', icon: CheckCircle2 };
  }
  if (s === 'operational_verified') {
    return { label: 'Operational Verified', bg: '#8b5cf615', color: '#8b5cf6', border: '#8b5cf630', icon: CheckCircle2 };
  }
  if (s === 'details_submitted' || s === 'submitted' || s === 'under_review') {
    return { label: 'Details Submitted', bg: '#10b98115', color: '#10b981', border: '#10b98130', icon: Clock };
  }
  if (s === 'rejected' || s === 'cancelled') {
    return { label: 'Rejected', bg: '#ef444415', color: '#ef4444', border: '#ef444430', icon: XCircle };
  }
  return { label: 'Pending', bg: '#6366f115', color: '#6366f1', border: '#6366f130', icon: Clock };
};

export const getProcessByBadge = (processBy, processType) => {
  const p = String(processBy || processType || '').toLowerCase();
  if (p.includes('physical')) {
    return { label: 'Physical Process', color: '#d97706', bg: '#fef3c7', border: '#f59e0b40' };
  }
  if (p.includes('cobrowsing') || p.includes('co_browsing') || p.includes('co-browsing') || p.includes('assist')) {
    return { label: 'Card Assist process(Co-Browsing)', color: '#ec4899', bg: '#fce7f3', border: '#f472b640' };
  }
  if (p.includes('share') || p.includes('linked_share') || p.includes('customer_self')) {
    return { label: 'Linked share', color: '#14b8a6', bg: '#14b8a618', border: '#14b8a640' };
  }
  if (p.includes('direct') || p.includes('bank') || p.includes('partner_self')) {
    return { label: 'Direct Bank Process', color: '#10b981', bg: '#10b98118', border: '#10b98140' };
  }
  return { label: 'Lead punching', color: '#8b5cf6', bg: '#8b5cf618', border: '#8b5cf640' };
};
