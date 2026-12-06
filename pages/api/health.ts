import type { NextApiRequest, NextApiResponse } from 'next';
import { ensureEmailSchedulerRunning } from '@/lib/emailScheduler';

export default function handler(_req: NextApiRequest, res: NextApiResponse) {
  ensureEmailSchedulerRunning();
  const token = (process.env.MCP_AUTH_TOKEN || '').trim();
  res.status(200).json({
    ok: true,
    service: 'job-hunt-mcp',
    mcpEndpoint: '/mcp',
    authProtected: Boolean(token),
  });
}
