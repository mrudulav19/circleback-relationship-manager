import { useMemo } from 'react';
import type { Contact } from '@/types';
import { getCheckInInfo, type CheckInInfo } from '@/utils/checkins';
import { useAppData } from './useAppData';

export interface ContactWithStatus {
  contact: Contact;
  checkIn: CheckInInfo;
}

/** Contacts annotated with their check-in status, using the user's timezone + preferences. */
export function useContactInsights(): ContactWithStatus[] {
  const { contacts, today, prefs } = useAppData();
  return useMemo(
    () => contacts.map((contact) => ({ contact, checkIn: getCheckInInfo(contact, today, prefs?.due_soon_window_days) })),
    [contacts, today, prefs?.due_soon_window_days],
  );
}
