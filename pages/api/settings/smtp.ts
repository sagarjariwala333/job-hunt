import type { NextApiRequest, NextApiResponse } from 'next';
import { setSetting } from '@/lib/db';
import { getSmtpConfig } from '@/lib/mailer';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    const cfg = await getSmtpConfig();
    res.status(200).json({
      ...cfg,
      pass: cfg.pass ? '••••••••' : '',
      hasPass: Boolean(cfg.pass),
    });
    return;
  }

  if (req.method === 'PUT') {
    const { host, port, secure, user, pass, fromName, fromEmail, dryRun } = req.body ?? {};
    if (host !== undefined) await setSetting('smtp_host', String(host).trim());
    if (port !== undefined) await setSetting('smtp_port', String(port).trim());
    if (secure !== undefined) await setSetting('smtp_secure', secure ? 'true' : 'false');
    if (user !== undefined) await setSetting('smtp_user', String(user).trim());
    if (pass !== undefined && pass !== '••••••••') await setSetting('smtp_pass', String(pass));
    if (fromName !== undefined) await setSetting('smtp_from_name', String(fromName).trim());
    if (fromEmail !== undefined) await setSetting('smtp_from_email', String(fromEmail).trim());
    if (dryRun !== undefined) await setSetting('smtp_dry_run', dryRun ? 'true' : 'false');

    const cfg = await getSmtpConfig();
    res.status(200).json({
      ...cfg,
      pass: cfg.pass ? '••••••••' : '',
      hasPass: Boolean(cfg.pass),
    });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
