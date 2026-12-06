import type { NextApiRequest, NextApiResponse } from 'next';
import {
  connectDb,
  CoverLetterModel,
  EmailQueueModel,
  JobMatchModel,
  JobModel,
  JobResumeModel,
  JobResumeVersionModel,
  JobVersionMatchModel,
  nowUtcStr,
  safeJsonParse,
  type CoverLetterRow,
  type JobLink,
  type JobMatchRow,
  type JobResumeRow,
  type JobRow,
  type JobVersionMatchRow,
} from '@/lib/db';
import { ensureBaselineVersion, listResumeVersions } from '@/lib/resumeVersions';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await connectDb();
  const id = Number(req.query.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: 'Invalid job id' });
    return;
  }

  if (req.method === 'GET') {
    const job = await JobModel.findOne({ id }).lean<JobRow>();
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }

    const [match, coverLetter, tailoredResumeRow] = await Promise.all([
      JobMatchModel.findOne({ job_id: id }).lean<JobMatchRow>(),
      CoverLetterModel.findOne({ job_id: id }).lean<CoverLetterRow>(),
      JobResumeModel.findOne({ job_id: id }).select('-pdf_data').lean<JobResumeRow>(),
    ]);

    await ensureBaselineVersion(id, false);
    const versionMatches = await JobVersionMatchModel.find({ job_id: id }).lean<
      JobVersionMatchRow[]
    >();

    const matchByVersion = new Map(
      versionMatches.map((vm) => [
        vm.version,
        {
          ...vm,
          gaps: safeJsonParse<string[]>(vm.gaps_json, []),
          suggestions: safeJsonParse<string[]>(vm.suggestions_json, []),
        },
      ])
    );

    const legacyMatch = match
      ? {
          ...match,
          gaps: safeJsonParse<string[]>(match.gaps_json, []),
          suggestions: safeJsonParse<string[]>(match.suggestions_json, []),
        }
      : null;

    const resumeVersions = (await listResumeVersions(id)).map((v) => {
      const { pdf_data: _omit, ...rest } = v;
      return {
        ...rest,
        patches: safeJsonParse(v.patches_json, []),
        warnings: safeJsonParse(v.warnings_json, []),
        match:
          matchByVersion.get(v.version) ||
          (v.version === 0 && legacyMatch ? { ...legacyMatch, version: 0 } : null),
      };
    });

    res.status(200).json({
      ...job,
      links: safeJsonParse<JobLink[]>(job.links_json, []),
      discovered_emails: safeJsonParse<Array<{ email: string; category: string; source: string }>>(
        job.discovered_emails_json || '[]',
        []
      ),
      match: match
        ? {
            ...match,
            gaps: safeJsonParse<string[]>(match.gaps_json, []),
            suggestions: safeJsonParse<string[]>(match.suggestions_json, []),
          }
        : null,
      cover_letter: coverLetter || null,
      tailored_resume: tailoredResumeRow || null,
      resume_versions: resumeVersions,
    });
    return;
  }

  if (req.method === 'PATCH') {
    const existing = await JobModel.findOne({ id }).lean<JobRow>();
    if (!existing) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }

    const {
      status = existing.status,
      chatgpt_summary = existing.chatgpt_summary,
      apply_url = existing.apply_url,
      location = existing.location,
      salary = existing.salary,
      hr_email = existing.hr_email,
    } = req.body ?? {};

    const updated = (await JobModel.findOneAndUpdate(
      { id },
      {
        $set: {
          status,
          chatgpt_summary,
          apply_url,
          location,
          salary,
          hr_email,
          updated_at: nowUtcStr(),
        },
      },
      { returnDocument: 'after', lean: true }
    )) as JobRow;

    res.status(200).json({
      ...updated,
      links: safeJsonParse<JobLink[]>(updated.links_json, []),
    });
    return;
  }

  if (req.method === 'DELETE') {
    await Promise.all([
      JobModel.deleteOne({ id }),
      JobResumeModel.deleteMany({ job_id: id }),
      JobResumeVersionModel.deleteMany({ job_id: id }),
      JobMatchModel.deleteMany({ job_id: id }),
      JobVersionMatchModel.deleteMany({ job_id: id }),
      CoverLetterModel.deleteMany({ job_id: id }),
      EmailQueueModel.updateMany({ job_id: id }, { $set: { job_id: null } }),
    ]);
    res.status(200).json({ ok: true });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
