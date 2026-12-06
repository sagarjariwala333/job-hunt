import type { NextApiRequest, NextApiResponse } from 'next';
import { connectDb, EmailQueueModel } from '@/lib/db';
import { sendQueuedEmail } from '@/lib/mailer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  await connectDb();
  const queued = await EmailQueueModel.find({ status: 'queued' })
    .sort({ id: 1 })
    .select('id')
    .lean<Array<{ id: number }>>();

  const results: Array<{ id: number; ok: boolean; error?: string }> = [];
  for (const item of queued) {
    try {
      await sendQueuedEmail(item.id);
      results.push({ id: item.id, ok: true });
    } catch (err) {
      results.push({
        id: item.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Send failed',
      });
    }
  }
  res.status(200).json({ total: queued.length, results });
}
