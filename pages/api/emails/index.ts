import type { NextApiRequest, NextApiResponse } from 'next';
import {
  connectDb,
  EmailQueueModel,
  getActiveResume,
  getNextSeq,
  JobModel,
  nowUtcStr,
  ResumeModel,
  type EmailQueueRow,
  type JobRow,
  type ResumeRow,
} from '@/lib/db';
import { ensureEmailSchedulerRunning } from '@/lib/emailScheduler';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  ensureEmailSchedulerRunning();
  await connectDb();

  if (req.method === 'GET') {
    const emails = await EmailQueueModel.find({}).sort({ id: -1 }).lean<EmailQueueRow[]>();
    const jobIds = [...new Set(emails.map((e) => e.job_id).filter((x): x is number => x != null))];
    const resumeIds = [
      ...new Set(emails.map((e) => e.resume_id).filter((x): x is number => x != null)),
    ];

    const [jobs, resumes] = await Promise.all([
      JobModel.find({ id: { $in: jobIds } })
        .select('id title company')
        .lean<Array<Pick<JobRow, 'id' | 'title' | 'company'>>>(),
      ResumeModel.find({ id: { $in: resumeIds } })
        .select('id filename')
        .lean<Array<Pick<ResumeRow, 'id' | 'filename'>>>(),
    ]);

    const jobMap = new Map(jobs.map((j) => [j.id, j]));
    const resumeMap = new Map(resumes.map((r) => [r.id, r]));

    const rows = emails.map((e) => {
      const j = e.job_id ? jobMap.get(e.job_id) : undefined;
      const r = e.resume_id ? resumeMap.get(e.resume_id) : undefined;
      return {
        ...e,
        job_title: j?.title ?? null,
        job_company: j?.company ?? null,
        resume_filename: r?.filename ?? null,
      };
    });

    res.status(200).json(rows);
    return;
  }

  if (req.method === 'POST') {
    const {
      job_id = null,
      to_email,
      subject,
      body,
      attach_resume = true,
      attach_cover_letter = true,
      scheduled_at = null,
    } = req.body ?? {};

    if (!to_email || !subject || !body) {
      res.status(400).json({ error: 'to_email, subject, and body are required' });
      return;
    }

    let normalizedScheduledAt: string | null = null;
    if (scheduled_at && String(scheduled_at).trim()) {
      const d = new Date(String(scheduled_at).trim());
      if (Number.isNaN(d.getTime())) {
        res.status(400).json({ error: 'Invalid scheduled_at date/time' });
        return;
      }
      normalizedScheduledAt = d.toISOString();
    }

    const status = normalizedScheduledAt ? 'scheduled' : 'queued';
    const activeResume = await getActiveResume();
    const now = nowUtcStr();
    const id = await getNextSeq('email_queue');

    const createdDoc = await EmailQueueModel.create({
      id,
      job_id: job_id ? Number(job_id) : null,
      resume_id: activeResume?.id ?? null,
      to_email: String(to_email).trim(),
      subject: String(subject).trim(),
      body: String(body).trim(),
      attach_resume: attach_resume ? 1 : 0,
      attach_cover_letter: attach_cover_letter ? 1 : 0,
      status,
      scheduled_at: normalizedScheduledAt,
      queued_by: 'app',
      created_at: now,
      updated_at: now,
    });

    if (job_id) {
      await JobModel.updateOne(
        { id: Number(job_id), status: { $ne: 'applied' } },
        { $set: { status: 'queued', updated_at: now } }
      );
    }

    res.status(201).json(createdDoc.toObject());
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
