import type { NextApiRequest, NextApiResponse } from 'next';
import { connectDb, JobModel, nowUtcStr, safeJsonParse, type JobLink, type JobRow } from '@/lib/db';
import { findCompanyEmailForJob } from '@/lib/emailFinder';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  await connectDb();
  const jobId = Number(req.query.id);
  if (!Number.isFinite(jobId)) {
    res.status(400).json({ error: 'Invalid job id' });
    return;
  }

  const job = await JobModel.findOne({ id: jobId }).lean<JobRow>();
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }

  const companyWebsite =
    typeof req.body?.company_website === 'string' ? req.body.company_website.trim() : '';

  const result = await findCompanyEmailForJob({
    company: job.company,
    description: job.description,
    chatgpt_summary: job.chatgpt_summary,
    apply_url: job.apply_url,
    links: safeJsonParse<JobLink[]>(job.links_json, []),
    company_website: companyWebsite,
  });

  if (result.best_email || result.all_emails.length > 0) {
    await JobModel.updateOne(
      { id: jobId },
      {
        $set: {
          hr_email: result.best_email || job.hr_email,
          discovered_emails_json: JSON.stringify(result.all_emails),
          updated_at: nowUtcStr(),
        },
      }
    );
  }

  res.status(200).json(result);
}
