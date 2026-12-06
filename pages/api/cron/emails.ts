import type { NextApiRequest, NextApiResponse } from 'next';
import { processDueScheduledEmails } from '@/lib/emailScheduler';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const secret = (process.env.CRON_SECRET || process.env.MCP_AUTH_TOKEN || '').trim();
  if (secret) {
    const authHeader = req.headers.authorization || '';
    const querySecret = typeof req.query.secret === 'string' ? req.query.secret : '';
    if (authHeader !== `Bearer ${secret}` && querySecret !== secret) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
  }

  try {
    const sent = await processDueScheduledEmails();
    res.status(200).json({ ok: true, sent });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Cron execution failed',
    });
  }
}
