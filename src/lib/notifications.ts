import { downloadTextFile } from './pdfExport';

export async function requestAndSendBrowserNotification(
  title: string,
  body: string,
): Promise<{ granted: boolean; message: string }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      granted: false,
      message:
        'Browser notifications are not supported on this device. You can download a Calendar (.ics) reminder instead.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission === 'granted') {
    new Notification(title, { body });
    return {
      granted: true,
      message: 'Browser notification enabled and test alert sent.',
    };
  }

  return {
    granted: false,
    message:
      'Notification permission was blocked. Enable notifications in browser site settings or export a Calendar (.ics) reminder.',
  };
}

export function downloadCalendarReminderIcs(params: {
  title: string;
  dueDate: string;
  description: string;
}) {
  const cleanDate = params.dueDate.replace(/[^0-9]/g, '').slice(0, 8);
  const dtStart = cleanDate.length === 8 ? `${cleanDate}T090000` : '20261215T090000';
  const dtEnd = cleanDate.length === 8 ? `${cleanDate}T093000` : '20261215T093000';

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VoxFormly//Citizen Deadline Reminder//EN',
    'BEGIN:VEVENT',
    `UID:voxformly-${Date.now()}@voxformly.app`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${params.title.replace(/\n/g, ' ')}`,
    `DESCRIPTION:${params.description.replace(/\n/g, ' ')}`,
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    'DESCRIPTION:VoxFormly Application Reminder',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  downloadTextFile(
    `VoxFormly_Reminder_${cleanDate || 'Deadline'}.ics`,
    ics,
    'text/calendar',
  );
}
