import type { NextApiRequest, NextApiResponse } from 'next';
import {
  connectDb,
  EmailQueueModel,
  getActiveResume,
  JobModel,
  JobResumeModel,
  JobResumeVersionModel,
  ResumeModel,
  toBuffer,
  type EmailQueueRow,
  type JobResumeRow,
  type JobResumeVersionRow,
  type JobRow,
  type ResumeRow,
} from '@/lib/db';
import { getSmtpConfig } from '@/lib/mailer';
import { downloadStoredFile } from '@/lib/storage';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  await connectDb();
  const id = Number(req.query.id);
  const email = await EmailQueueModel.findOne({ id }).lean<EmailQueueRow>();
  if (!email) {
    res.status(404).json({ error: 'Queued email not found' });
    return;
  }

  const smtpCfg = await getSmtpConfig();
  const applicantSlug =
    smtpCfg.fromName && smtpCfg.fromName !== 'Job Applicant'
      ? smtpCfg.fromName.replace(/[^a-zA-Z0-9_-]+/g, '_')
      : '';

  if (email.job_id) {
    const [tailored, selectedVersion, job] = await Promise.all([
      JobResumeModel.findOne({ job_id: email.job_id }).lean<JobResumeRow>(),
      JobResumeVersionModel.findOne({ job_id: email.job_id, is_selected: 1 }).lean<JobResumeVersionRow>(),
      JobModel.findOne({ id: email.job_id }).select('company').lean<Pick<JobRow, 'company'>>(),
    ]);

    const companySlug = (job?.company || 'Application').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const sourcePdfPath = selectedVersion?.pdf_path || tailored?.pdf_path || '';
    const sourcePdfData = toBuffer(selectedVersion?.pdf_data) || toBuffer(tailored?.pdf_data);

    const pdfBuf = (sourcePdfPath ? await downloadStoredFile(sourcePdfPath) : null) || sourcePdfData;
    if (pdfBuf) {
      const filename = applicantSlug
        ? `${applicantSlug}_Resume_${companySlug}.pdf`
        : `Resume_${companySlug}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.status(200).send(pdfBuf);
      return;
    }
  }

  const resume = email.resume_id
    ? await ResumeModel.findOne({ id: email.resume_id }).lean<ResumeRow>()
    : await getActiveResume();

  if (!resume) {
    res.status(404).json({ error: 'No resume found for this email' });
    return;
  }

  const fileBuf =
    (resume.stored_path ? await downloadStoredFile(resume.stored_path) : null) ||
    toBuffer(resume.file_data);

  if (!fileBuf) {
    res.status(404).json({ error: 'Resume file data not found in storage' });
    return;
  }

  res.setHeader('Content-Type', resume.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${resume.filename}"`);
  res.status(200).send(fileBuf);
}
