import type { NextApiRequest, NextApiResponse } from 'next';
import { connectDb, ResumeModel, type ResumeRow } from '@/lib/db';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  await connectDb();
  const id = Number(req.query.id);
  const existing = await ResumeModel.findOne({ id }).select('id').lean<{ id: number }>();
  if (!existing) {
    res.status(404).json({ error: 'Resume not found' });
    return;
  }

  await ResumeModel.updateMany({}, { $set: { is_active: 0 } });
  const updated = await ResumeModel.findOneAndUpdate(
    { id },
    { $set: { is_active: 1 } },
    { returnDocument: 'after', lean: true }
  )
    .select('-file_data')
    .lean<ResumeRow>();

  res.status(200).json(updated);
}
