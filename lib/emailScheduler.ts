import { connectDb, EmailQueueModel, type EmailQueueRow } from './db';
import { sendQueuedEmail } from './mailer';

const globalForScheduler = globalThis as unknown as {
  __jobHuntSchedulerTimer?: ReturnType<typeof setInterval>;
  __jobHuntSchedulerBusy?: boolean;
};

export async function processDueScheduledEmails(): Promise<number> {
  if (globalForScheduler.__jobHuntSchedulerBusy) return 0;
  globalForScheduler.__jobHuntSchedulerBusy = true;

  let sentCount = 0;
  try {
    await connectDb();
    const scheduled = await EmailQueueModel.find({
      status: 'scheduled',
      scheduled_at: { $ne: null },
    })
      .select('id scheduled_at')
      .lean<Array<Pick<EmailQueueRow, 'id' | 'scheduled_at'>>>();

    const nowMs = Date.now();
    const due = scheduled
      .filter((row) => {
        if (!row.scheduled_at) return false;
        const ts = Date.parse(row.scheduled_at);
        return !Number.isNaN(ts) && ts <= nowMs;
      })
      .sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!));

    for (const row of due) {
      try {
        await sendQueuedEmail(row.id);
        sentCount++;
      } catch (err) {
        console.error(`Scheduled email #${row.id} failed:`, err);
      }
    }
  } finally {
    globalForScheduler.__jobHuntSchedulerBusy = false;
  }

  return sentCount;
}

/**
 * Starts a background 30-second poller to dispatch scheduled Gmail SMTP emails.
 */
export function ensureEmailSchedulerRunning(): void {
  if (globalForScheduler.__jobHuntSchedulerTimer) return;

  globalForScheduler.__jobHuntSchedulerTimer = setInterval(() => {
    processDueScheduledEmails().catch((err) => {
      console.error('Email scheduler tick error:', err);
    });
  }, 30_000);
}
