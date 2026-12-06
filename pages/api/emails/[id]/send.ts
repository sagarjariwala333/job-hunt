import type { NextApiRequest, NextApiResponse } from 'next';
import { sendQueuedEmail } from '@/lib/mailer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const id = Number(req.query.id);
  try {
    const updated = await sendQueuedEmail(id);
    res.status(200).json(updated);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to send email',
    });
  }
}
