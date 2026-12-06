import type { NextApiRequest, NextApiResponse } from 'next';
import {
  connectDb,
  CoverLetterModel,
  EmailQueueModel,
  getNextSeq,
  JobMatchModel,
  JobModel,
  JobResumeModel,
  JobResumeVersionModel,
  JobVersionMatchModel,
  nowUtcStr,
  safeJsonParse,
  type JobLink,
  type JobMatchRow,
  type JobRow,
} from '@/lib/db';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await connectDb();

  if (req.method === 'GET') {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const filter: Record<string, unknown> = {};
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: rx }, { company: rx }, { description: rx }];
    }

    const jobs = await JobModel.find(filter).sort({ id: -1 }).lean<JobRow[]>();
    const jobIds = jobs.map((j) => j.id);

    const [
      matches,
      coverLetters,
      versionMatches,
      tailoredVersions,
      jobResumes,
      queuedEmails,
    ] = await Promise.all([
      JobMatchModel.find({ job_id: { $in: jobIds } })
        .select('job_id match_percentage call_probability will_get_call synced_at')
        .lean<JobMatchRow[]>(),
      CoverLetterModel.find({ job_id: { $in: jobIds } })
        .select('job_id')
        .lean<Array<{ job_id: number }>>(),
      JobVersionMatchModel.find({ job_id: { $in: jobIds } })
        .select('job_id')
        .lean<Array<{ job_id: number }>>(),
      JobResumeVersionModel.find({ job_id: { $in: jobIds }, version: { $gt: 0 } })
        .select('job_id')
        .lean<Array<{ job_id: number }>>(),
      JobResumeModel.find({ job_id: { $in: jobIds } })
        .select('job_id')
        .lean<Array<{ job_id: number }>>(),
      EmailQueueModel.find({
        job_id: { $in: jobIds },
        status: { $in: ['queued', 'scheduled', 'sent'] },
      })
        .select('job_id status')
        .lean<Array<{ job_id: number; status: string }>>(),
    ]);

    const matchMap = new Map(matches.map((m) => [m.job_id, m]));
    const coverSet = new Set(coverLetters.map((c) => c.job_id));
    const versionMatchSet = new Set(versionMatches.map((vm) => vm.job_id));
    const tailoredSet = new Set([
      ...tailoredVersions.map((v) => v.job_id),
      ...jobResumes.map((r) => r.job_id),
    ]);
    const emailStatusesByJob = new Map<number, Set<string>>();
    for (const eq of queuedEmails) {
      if (!eq.job_id) continue;
      if (!emailStatusesByJob.has(eq.job_id)) {
        emailStatusesByJob.set(eq.job_id, new Set());
      }
      emailStatusesByJob.get(eq.job_id)!.add(eq.status);
    }

    const filtered = jobs.filter((j) => {
      if (!status || status === 'all') return true;
      const eqStatuses = emailStatusesByJob.get(j.id) || new Set<string>();
      const hasCoverAndMatch =
        coverSet.has(j.id) && (matchMap.has(j.id) || versionMatchSet.has(j.id));
      const isQueuedOrApplied =
        j.status === 'queued' ||
        j.status === 'applied' ||
        eqStatuses.has('queued') ||
        eqStatuses.has('scheduled') ||
        eqStatuses.has('sent');

      if (status === 'no_resume') return !hasCoverAndMatch && !isQueuedOrApplied;
      if (status === 'resume_stage') return hasCoverAndMatch && !isQueuedOrApplied;
      if (status === 'queued')
        return j.status === 'queued' || eqStatuses.has('queued') || eqStatuses.has('scheduled');
      if (status === 'applied') return j.status === 'applied' || eqStatuses.has('sent');
      return j.status === status;
    });

    res.status(200).json(
      filtered.map((row) => {
        const m = matchMap.get(row.id);
        return {
          ...row,
          match_percentage: m?.match_percentage ?? null,
          call_probability: m?.call_probability ?? null,
          will_get_call: m?.will_get_call ?? null,
          match_synced_at: m?.synced_at ?? null,
          has_cover_letter: coverSet.has(row.id) ? 1 : 0,
          has_tailored_resume: tailoredSet.has(row.id) ? 1 : 0,
          links: safeJsonParse<JobLink[]>(row.links_json, []),
        };
      })
    );
    return;
  }

  if (req.method === 'POST') {
    const {
      title,
      company,
      description,
      chatgpt_summary = '',
      apply_url = '',
      links = [],
      location = '',
      salary = '',
      job_type = '',
    } = req.body ?? {};

    if (!title || !company || !description) {
      res.status(400).json({ error: 'title, company, and description are required' });
      return;
    }

    const now = nowUtcStr();
    const id = await getNextSeq('jobs');
    const createdDoc = await JobModel.create({
      id,
      title: String(title).trim(),
      company: String(company).trim(),
      location: String(location).trim(),
      salary: String(salary).trim(),
      job_type: String(job_type).trim(),
      apply_url: String(apply_url).trim(),
      links_json: JSON.stringify(Array.isArray(links) ? links : []),
      description: String(description).trim(),
      chatgpt_summary: String(chatgpt_summary).trim(),
      status: 'saved',
      source: 'app',
      created_at: now,
      updated_at: now,
    });
    const created = createdDoc.toObject() as JobRow;

    res.status(201).json({
      ...created,
      links: safeJsonParse<JobLink[]>(created.links_json, []),
    });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
