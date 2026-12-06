import type { NextApiRequest, NextApiResponse } from 'next';
import { connectDb, EmailQueueModel, JobModel, nowUtcStr, type EmailQueueRow } from '@/lib/db';
import { ensureEmailSchedulerRunning } from '@/lib/emailScheduler';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  ensureEmailSchedulerRunning();
  await connectDb();
  const id = Number(req.query.id);

  if (req.method === 'PATCH') {
    const existing = await EmailQueueModel.findOne({ id }).lean<EmailQueueRow>();
    if (!existing) {
      res.status(404).json({ error: 'Queued email not found' });
      return;
    }

    const {
      to_email = existing.to_email,
      subject = existing.subject,
      body = existing.body,
      attach_resume = Boolean(existing.attach_resume),
      attach_cover_letter = Boolean(existing.attach_cover_letter),
      scheduled_at,
      status = existing.status,
    } = req.body ?? {};

    let nextScheduledAt = existing.scheduled_at;
    let nextStatus = status;

    if (scheduled_at !== undefined) {
      if (scheduled_at && String(scheduled_at).trim()) {
        const d = new Date(String(scheduled_at).trim());
        if (Number.isNaN(d.getTime())) {
          res.status(400).json({ error: 'Invalid scheduled_at date/time' });
          return;
        }
        nextScheduledAt = d.toISOString();
        if (nextStatus !== 'sent') {
          nextStatus = 'scheduled';
        }
      } else {
        nextScheduledAt = null;
        if (nextStatus === 'scheduled') {
          nextStatus = 'queued';
        }
      }
    }

    const isMarkingDone = nextStatus === 'sent' && existing.status !== 'sent';
    const updated = await EmailQueueModel.findOneAndUpdate(
      { id },
      {
        $set: {
          to_email: String(to_email).trim(),
          subject: String(subject).trim(),
          body: String(body).trim(),
          attach_resume: attach_resume ? 1 : 0,
          attach_cover_letter: attach_cover_letter ? 1 : 0,
          scheduled_at: nextScheduledAt,
          status: nextStatus,
          ...(isMarkingDone ? { error_message: '', sent_at: nowUtcStr() } : {}),
          updated_at: nowUtcStr(),
        },
      },
      { returnDocument: 'after', lean: true }
    );

    if (isMarkingDone && existing.job_id) {
      await JobModel.updateOne(
        { id: existing.job_id },
        { $set: { status: 'applied', updated_at: nowUtcStr() } }
      );
    }

    res.status(200).json(updated);
    return;
  }

  if (req.method === 'DELETE') {
    await EmailQueueModel.deleteOne({ id });
    res.status(200).json({ ok: true });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
