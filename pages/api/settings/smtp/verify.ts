import type { NextApiRequest, NextApiResponse } from 'next';
import { verifySmtpConnection } from '@/lib/mailer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const result = await verifySmtpConnection();
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      message: err instanceof Error ? err.message : 'SMTP verification failed',
    });
  }
}
