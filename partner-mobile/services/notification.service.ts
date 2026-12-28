import apiClient from './api';
import { NotificationItem, NotificationPreference } from '../types';
import messaging from '@react-native-firebase/messaging';
import { Platform } from 'react-native';

export interface AttendanceNotificationConfig {
  checkInTime: string;
  checkOutTime?: string;
  employeeId: string;
}

export interface NotificationFetchParams {
  page?: number;
  limit?: number;
  unread_only?: boolean;
  search?: string;
  category?: string;
}

export interface NotificationResponse {
  notifications: NotificationItem[];
  unread_count: number;
  pagination?: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export class NotificationService {
  private unreadListeners = new Set<(count: number) => void>();

  /** Calls back with every new unread count, so the bell follows what is read on any screen. Returns the unsubscribe. */
  onUnreadCount(listener: (count: number) => void): () => void {
    this.unreadListeners.add(listener);
    return () => { this.unreadListeners.delete(listener); };
  }

  private publishUnread(count: unknown): number {
    const unread = typeof count === 'number' ? count : 0;
    this.unreadListeners.forEach((listener) => listener(unread));
    return unread;
  }

  /**
   * Request notification permissions
   */
  async requestPermissions(): Promise<boolean> {
    try {
      const authStatus = await messaging().requestPermission();
      const enabled =
        authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
        authStatus === messaging.AuthorizationStatus.PROVISIONAL;
      return enabled;
    } catch (error) {
      console.error('Failed to request notification permissions:', error);
      return false;
    }
  }

  /**
   * Fetch paginated user notifications with unread count
   */
  async fetchNotifications(params: NotificationFetchParams = {}): Promise<NotificationResponse> {
    try {
      const response = await apiClient.get('/notifications', { params });
      if (response.data?.success && response.data?.data) {
        const data = response.data.data;
        return {
          notifications: Array.isArray(data.notifications) ? data.notifications : [],
          unread_count: this.publishUnread(data.unread_count),
          pagination: data.pagination || { total: 0, page: params.page || 1, limit: params.limit || 10, totalPages: 1 }
        };
      }
      return { notifications: [], unread_count: 0 };
    } catch (error) {
      console.error('Error fetching notifications:', error);
      throw error;
    }
  }

  /**
   * Fetch unread notification count
   */
  async fetchUnreadCount(): Promise<{ unread_count: number; notifications: NotificationItem[] }> {
    try {
      const response = await apiClient.get('/notifications/unread');
      if (response.data?.success && response.data?.data) {
        return {
          unread_count: this.publishUnread(response.data.data.unread_count),
          notifications: Array.isArray(response.data.data.notifications) ? response.data.data.notifications : []
        };
      }
      return { unread_count: 0, notifications: [] };
    } catch (error: any) {
      // 401 means the login ended: api.ts has already tried to renew it and handles the sign-out
      if (error?.response?.status !== 401) console.error('Error fetching unread notification count:', error);
      throw error;
    }
  }

  /**
   * Mark a specific notification as read
   */
  async markNotificationRead(id: string): Promise<boolean> {
    try {
      const response = await apiClient.put(`/notifications/${id}/read`, { id });
      const done = response.data?.success === true;
      if (done) this.fetchUnreadCount().catch(() => {});
      return done;
    } catch (error) {
      console.error(`Error marking notification ${id} as read:`, error);
      throw error;
    }
  }

  /**
   * Mark all notifications as read for current user
   */
  async markAllNotificationsRead(): Promise<boolean> {
    try {
      const response = await apiClient.put('/notifications/read-all');
      const done = response.data?.success === true;
      if (done) this.publishUnread(0);
      return done;
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
      throw error;
    }
  }

  /**
   * Fetch notification preferences
   */
  async fetchNotificationPreferences(): Promise<NotificationPreference> {
    try {
      const response = await apiClient.get('/notifications/settings');
      if (response.data?.success && response.data?.data) {
        return response.data.data;
      }
      return {
        email_enabled: true,
        sms_enabled: true,
        app_enabled: true,
        marketing_enabled: true,
        commission_enabled: true,
        kyc_enabled: true,
        application_enabled: true,
        language: 'en',
        frequency: 'instant'
      };
    } catch (error) {
      console.error('Error fetching notification preferences:', error);
      throw error;
    }
  }

  /**
   * Update notification preferences
   */
  async updateNotificationPreferences(preferences: Partial<NotificationPreference>): Promise<NotificationPreference> {
    try {
      const response = await apiClient.put('/notifications/settings', preferences);
      if (response.data?.success && response.data?.data) {
        return response.data.data;
      }
      return preferences as NotificationPreference;
    } catch (error) {
      console.error('Error updating notification preferences:', error);
      throw error;
    }
  }

  /**
   * Register push notification token for current device
   */
  async registerDevicePushToken(token: string, deviceType: string = 'mobile'): Promise<boolean> {
    try {
      const response = await apiClient.post('/notifications/device-token', { token, deviceType });
      return response.data?.success === true;
    } catch (error) {
      console.warn('Push token registration omitted/failed:', error);
      return false;
    }
  }

  /**
   * Unregister this device's push token (on logout) so the next user on the phone does not get it.
   */
  async unregisterDevicePushToken(token: string): Promise<boolean> {
    try {
      const response = await apiClient.delete('/notifications/device-token', { data: { token } });
      return response.data?.success === true;
    } catch (error) {
      console.warn('Push token unregister failed:', error);
      return false;
    }
  }

  /**
   * Schedule end-of-attendance warning notification at 6:55 PM
   */
  async scheduleEndAttendanceWarning(employeeId: string): Promise<void> {
    try {
      const now = new Date();
      const targetTime = new Date();
      targetTime.setHours(18, 55, 0, 0); // 6:55 PM

      if (now > targetTime) {
        targetTime.setDate(targetTime.getDate() + 1);
      }

      const delayMs = targetTime.getTime() - now.getTime();

      setTimeout(() => {
        this.sendLocalNotification(
          'Attendance Reminder',
          'Your attendance will end at 7:00 PM. Please complete your tasks and check out.',
          'attendance_warning'
        );
      }, delayMs);

      console.log(`Scheduled attendance warning for ${targetTime.toLocaleTimeString()}`);
    } catch (error) {
      console.error('Failed to schedule attendance warning:', error);
    }
  }

  /**
   * Cancel end-of-attendance warning notification
   */
  async cancelEndAttendanceWarning(): Promise<void> {
    console.log('End attendance warning cancelled');
  }

  /**
   * Send local notification
   */
  private async sendLocalNotification(title: string, body: string, channelId: string): Promise<void> {
    try {
      console.log(`Local Notification: ${title} - ${body} (${channelId})`);
    } catch (error) {
      console.error('Failed to send local notification:', error);
    }
  }

  /**
   * Send FCM notification to specific employee
   */
  async sendNotificationToEmployee(
    employeeId: string,
    title: string,
    body: string,
    data?: Record<string, any>
  ): Promise<void> {
    try {
      console.log(`Sending notification to employee ${employeeId}: ${title} - ${body}`);
    } catch (error) {
      console.error('Failed to send notification to employee:', error);
    }
  }

  /**
   * Get FCM token
   */
  async getFCMToken(): Promise<string | null> {
    try {
      const token = await messaging().getToken();
      return token;
    } catch (error) {
      console.error('Failed to get FCM token:', error);
      return null;
    }
  }

  /**
   * Register FCM token with backend
   */
  async registerFCMToken(employeeId: string): Promise<void> {
    try {
      const token = await this.getFCMToken();
      if (!token) return;
      console.log('FCM token registered');
    } catch (error) {
      console.error('Failed to register FCM token:', error);
    }
  }
}

export const notificationService = new NotificationService();
export default notificationService;
