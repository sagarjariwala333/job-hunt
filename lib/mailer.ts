import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import PDFDocument from 'pdfkit';
import {
  connectDb,
  CoverLetterModel,
  EmailQueueModel,
  getActiveResume,
  getSetting,
  JobModel,
  JobResumeModel,
  nowUtcStr,
  ResumeModel,
  toBuffer,
  type CoverLetterRow,
  type EmailQueueRow,
  type JobResumeRow,
  type JobRow,
  type ResumeRow,
} from './db';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
  dryRun: boolean;
}

export async function getSmtpConfig(): Promise<SmtpConfig> {
  const [host, port, secure, user, pass, fromName, fromEmail, dryRun] = await Promise.all([
    getSetting('smtp_host', process.env.SMTP_HOST || 'smtp.gmail.com'),
    getSetting('smtp_port', process.env.SMTP_PORT || '587'),
    getSetting('smtp_secure', process.env.SMTP_SECURE || 'false'),
    getSetting('smtp_user', process.env.SMTP_USER || ''),
    getSetting('smtp_pass', process.env.SMTP_PASS || ''),
    getSetting('smtp_from_name', process.env.SMTP_FROM_NAME || 'Job Applicant'),
    getSetting('smtp_from_email', process.env.SMTP_FROM_EMAIL || ''),
    getSetting('smtp_dry_run', 'false'),
  ]);

  return {
    host,
    port: Number(port) || 587,
    secure: secure === 'true',
    user,
    pass,
    fromName,
    fromEmail,
    dryRun: dryRun === 'true',
  };
}

/**
 * Renders cover letter text into an in-memory PDF buffer for email attachment.
 */
export function buildCoverLetterPdf(text: string, title = 'Cover Letter'): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 56, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.info.Title = title;
    doc.font('Helvetica').fontSize(11).lineGap(4).text(text, {
      align: 'left',
    });
    doc.end();
  });
}

export async function verifySmtpConnection(): Promise<{ ok: boolean; message: string }> {
  const cfg = await getSmtpConfig();
  if (!cfg.user || !cfg.pass) {
    return { ok: false, message: 'SMTP username and password/app-password are required.' };
  }
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
  });
  await transporter.verify();
  return { ok: true, message: `Connected to ${cfg.host}:${cfg.port} as ${cfg.user}` };
}

export async function sendQueuedEmail(emailId: number): Promise<EmailQueueRow> {
  await connectDb();
  const email = await EmailQueueModel.findOne({ id: emailId }).lean<EmailQueueRow>();
  if (!email) {
    throw new Error(`Email #${emailId} not found.`);
  }

  const cfg = await getSmtpConfig();
  const attachments: Array<{ filename: string; path?: string; content?: Buffer }> = [];

  if (email.attach_resume) {
    let attachedTailored = false;
    if (email.job_id) {
      const tailored = await JobResumeModel.findOne({ job_id: email.job_id }).lean<JobResumeRow>();
      const job = await JobModel.findOne({ id: email.job_id })
        .select('company')
        .lean<Pick<JobRow, 'company'>>();
      const companySlug = (job?.company || 'Job').replace(/[^a-zA-Z0-9_-]+/g, '_');

      const pdfBuf = toBuffer(tailored?.pdf_data);
      if (pdfBuf) {
        attachments.push({
          filename: `Resume_${companySlug}.pdf`,
          content: pdfBuf,
        });
        attachedTailored = true;
      } else if (tailored && tailored.pdf_path && fs.existsSync(tailored.pdf_path)) {
        attachments.push({
          filename: `Resume_${companySlug}.pdf`,
          path: path.resolve(tailored.pdf_path),
        });
        attachedTailored = true;
      }
    }

    if (!attachedTailored) {
      const resume = email.resume_id
        ? await ResumeModel.findOne({ id: email.resume_id }).lean<ResumeRow>()
        : await getActiveResume();

      const fileBuf = toBuffer(resume?.file_data);
      if (resume && fileBuf) {
        attachments.push({
          filename: resume.filename,
          content: fileBuf,
        });
      } else if (resume && resume.stored_path && fs.existsSync(resume.stored_path)) {
        attachments.push({
          filename: resume.filename,
          path: path.resolve(resume.stored_path),
        });
      }
    }
  }

  if (email.attach_cover_letter) {
    let coverText = '';
    let jobTitle = 'Cover_Letter';
    if (email.job_id) {
      const cl = await CoverLetterModel.findOne({ job_id: email.job_id }).lean<CoverLetterRow>();
      const job = await JobModel.findOne({ id: email.job_id }).lean<JobRow>();
      if (cl?.content) coverText = cl.content;
      if (job) jobTitle = `Cover_Letter_${job.company.replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
    }
    if (!coverText.trim()) {
      coverText = email.body;
    }
    if (coverText.trim()) {
      const pdfBuf = await buildCoverLetterPdf(coverText, jobTitle);
      attachments.push({
        filename: `${jobTitle}.pdf`,
        content: pdfBuf,
      });
    }
  }

  const now = nowUtcStr();
  try {
    if (cfg.dryRun) {
      await EmailQueueModel.updateOne(
        { id: email.id },
        {
          $set: {
            status: 'sent',
            error_message: `[DRY RUN] Simulated send with ${attachments.length} attachment(s): ${attachments
              .map((a) => a.filename)
              .join(', ')}`,
            sent_at: now,
            updated_at: now,
          },
        }
      );
    } else {
      if (!cfg.user || !cfg.pass) {
        throw new Error(
          'SMTP credentials are not configured. Open SMTP Settings in the app or enable Dry Run mode.'
        );
      }
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: { user: cfg.user, pass: cfg.pass },
      });
      const fromAddr = cfg.fromEmail || cfg.user;
      await transporter.sendMail({
        from: cfg.fromName ? `"${cfg.fromName}" <${fromAddr}>` : fromAddr,
        to: email.to_email,
        subject: email.subject,
        text: email.body,
        attachments,
      });

      await EmailQueueModel.updateOne(
        { id: email.id },
        {
          $set: {
            status: 'sent',
            error_message: '',
            sent_at: now,
            updated_at: now,
          },
        }
      );
    }

    if (email.job_id) {
      await JobModel.updateOne(
        { id: email.job_id },
        { $set: { status: 'applied', updated_at: now } }
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await EmailQueueModel.updateOne(
      { id: email.id },
      {
        $set: {
          status: 'failed',
          error_message: message,
          updated_at: now,
        },
      }
    );
    throw err;
  }

  return (await EmailQueueModel.findOne({ id: email.id }).lean<EmailQueueRow>()) as EmailQueueRow;
}
