import type { NextApiRequest, NextApiResponse } from 'next';
import {
  connectDb,
  CoverLetterModel,
  getNextSeq,
  JobModel,
  nowUtcStr,
  type CoverLetterRow,
  type JobRow,
} from '@/lib/db';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'PUT') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  await connectDb();
  const jobId = Number(req.query.id);
  const job = await JobModel.findOne({ id: jobId })
    .select('id status')
    .lean<Pick<JobRow, 'id' | 'status'>>();
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }

  const { content, subject_suggestion = '' } = req.body ?? {};
  if (typeof content !== 'string' || !content.trim()) {
    res.status(400).json({ error: 'Cover letter content is required' });
    return;
  }

  const now = nowUtcStr();
  const existing = await CoverLetterModel.findOne({ job_id: jobId }).lean<CoverLetterRow>();
  let coverLetter: CoverLetterRow;

  if (existing) {
    coverLetter = (await CoverLetterModel.findOneAndUpdate(
      { job_id: jobId },
      {
        $set: {
          subject_suggestion: String(subject_suggestion).trim(),
          content: content.trim(),
          version: existing.version + 1,
          updated_by: 'user',
          updated_at: now,
        },
      },
      { returnDocument: 'after', lean: true }
    )) as CoverLetterRow;
  } else {
    const doc = await CoverLetterModel.create({
      id: await getNextSeq('cover_letters'),
      job_id: jobId,
      subject_suggestion: String(subject_suggestion).trim(),
      content: content.trim(),
      version: 1,
      updated_by: 'user',
      created_at: now,
      updated_at: now,
    });
    coverLetter = doc.toObject() as CoverLetterRow;
  }

  if (job.status === 'saved' || job.status === 'analyzed') {
    await JobModel.updateOne(
      { id: jobId },
      { $set: { status: 'cover_letter_ready', updated_at: now } }
    );
  }

  res.status(200).json(coverLetter);
}
