import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSharedNotificationsContext } from '../context/RealtimeDataContext';
import {
  deleteNotificationRecord,
  markAllNotificationsRead,
  markNotificationRead,
  saveNotificationPreferences,
  subscribeToNotificationPreferences,
  subscribeToNotifications,
} from '../services/notificationService';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  groupNotificationsByDate,
  isNotificationEnabledForEvent,
} from '../utils/notificationTypes';
import { useAuth } from './useAuth';

export function useNotifications() {
  const shared = useSharedNotificationsContext();
  const { firebaseUser } = useAuth();
  const uid = firebaseUser?.uid || null;

  const [rawNotifications, setRawNotifications] = useState([]);
  const [preferences, setPreferences] = useState(DEFAULT_NOTIFICATION_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (shared) return undefined;
    if (!uid) {
      setRawNotifications([]);
      setPreferences(DEFAULT_NOTIFICATION_PREFERENCES);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setError('');

    const unsubNotif = subscribeToNotifications(
      uid,
      (list) => {
        setRawNotifications(list);
        setLoading(false);
      },
      (err) => {
        setError(err.message || 'Unable to load notifications.');
        setLoading(false);
      }
    );

    const unsubPrefs = subscribeToNotificationPreferences(
      uid,
      setPreferences,
      () => {}
    );

    return () => {
      unsubNotif();
      unsubPrefs();
    };
  }, [shared, uid]);

  // Respect user's own notification preferences cleanly
  const notifications = useMemo(
    () =>
      rawNotifications.filter((n) =>
        isNotificationEnabledForEvent(n.eventType, n.category, preferences)
      ),
    [rawNotifications, preferences]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const groupedByDate = useMemo(
    () => groupNotificationsByDate(notifications),
    [notifications]
  );

  const markRead = useCallback(async (notificationId) => {
    await markNotificationRead(notificationId);
  }, []);

  const markAllRead = useCallback(async () => {
    await markAllNotificationsRead(notifications);
  }, [notifications]);

  const dismiss = useCallback(async (notificationId) => {
    await deleteNotificationRecord(notificationId);
  }, []);

  const updatePreferences = useCallback(
    async (nextPrefs) => {
      if (!uid) throw new Error('Sign in required.');
      const saved = await saveNotificationPreferences(uid, nextPrefs);
      setPreferences(saved);
      return saved;
    },
    [uid]
  );

  const localValue = useMemo(
    () => ({
      notifications,
      rawNotifications,
      groupedByDate,
      unreadCount,
      preferences,
      loading,
      error,
      markRead,
      markAllRead,
      dismiss,
      updatePreferences,
    }),
    [
      notifications,
      rawNotifications,
      groupedByDate,
      unreadCount,
      preferences,
      loading,
      error,
      markRead,
      markAllRead,
      dismiss,
      updatePreferences,
    ]
  );

  return shared || localValue;
}
