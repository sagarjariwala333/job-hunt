import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  connectDb,
  CoverLetterModel,
  EmailQueueModel,
  getActiveResume,
  getContextResumes,
  getNextSeq,
  JobMatchModel,
  JobModel,
  JobVersionMatchModel,
  nowUtcStr,
  safeJsonParse,
  type CoverLetterRow,
  type JobLink,
  type JobMatchRow,
  type JobRow,
  type JobVersionMatchRow,
} from './db';
import { findCompanyEmailForJob } from './emailFinder';
import { applyLatexPatches, type LatexPatch } from './resumeMetrics';
import { ensureBaselineVersion, listResumeVersions, saveNewResumeVersion } from './resumeVersions';
import { ensureEmailSchedulerRunning } from './emailScheduler';

function textResponse(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createJobHuntMcpServer(): McpServer {
  const server = new McpServer({
    name: 'job-hunt-mcp',
    version: '1.0.0',
  });

  server.tool(
    'store_jobs',
    'Store one or more jobs discovered during job search into the application database with JD, necessary links, and ChatGPT summary.',
    {
      jobs: z
        .array(
          z.object({
            title: z.string().min(1).describe('Job title'),
            company: z.string().min(1).describe('Company name'),
            description: z.string().min(1).describe('Full job description (JD)'),
            chatgpt_summary: z
              .string()
              .optional()
              .describe('Concise AI summary of the role, requirements, and highlights'),
            apply_url: z.string().optional().describe('Primary application URL'),
            links: z
              .array(
                z.object({
                  label: z.string().describe('Link label, e.g. Job Post, Company Site, LinkedIn'),
                  url: z.string().describe('Full URL'),
                })
              )
              .optional()
              .describe('Necessary links related to the job'),
            location: z.string().optional().describe('Location or Remote'),
            salary: z.string().optional().describe('Salary range if available'),
            job_type: z.string().optional().describe('Full-time, Contract, Internship, etc.'),
          })
        )
        .min(1),
    },
    async ({ jobs }) => {
      await connectDb();
      const stored: Array<{ id: number; title: string; company: string }> = [];
      const now = nowUtcStr();

      for (const job of jobs) {
        const id = await getNextSeq('jobs');
        await JobModel.create({
          id,
          title: job.title.trim(),
          company: job.company.trim(),
          location: (job.location || '').trim(),
          salary: (job.salary || '').trim(),
          job_type: (job.job_type || '').trim(),
          apply_url: (job.apply_url || '').trim(),
          links_json: JSON.stringify(job.links || []),
          description: job.description.trim(),
          chatgpt_summary: (job.chatgpt_summary || '').trim(),
          status: 'saved',
          source: 'chatgpt',
          created_at: now,
          updated_at: now,
        });
        stored.push({
          id,
          title: job.title.trim(),
          company: job.company.trim(),
        });
      }

      return textResponse({
        message: `Stored ${stored.length} job(s) in the application database.`,
        stored_jobs: stored,
      });
    }
  );

  server.tool(
    'list_jobs',
    'List stored jobs from the application database, optionally filtered by status or search query.',
    {
      status: z
        .enum(['saved', 'analyzed', 'cover_letter_ready', 'queued', 'applied', 'archived'])
        .optional(),
      search: z.string().optional().describe('Filter by title, company, or description'),
      limit: z.number().int().min(1).max(50).optional().default(20),
    },
    async ({ status, search, limit }) => {
      await connectDb();
      const filter: Record<string, unknown> = {};
      if (status) {
        filter.status = status;
      }
      if (search && search.trim()) {
        const rx = new RegExp(escapeRegex(search.trim()), 'i');
        filter.$or = [{ title: rx }, { company: rx }, { description: rx }];
      }

      const jobDocs = await JobModel.find(filter)
        .sort({ id: -1 })
        .limit(limit)
        .select(
          'id title company location salary job_type apply_url status chatgpt_summary created_at'
        )
        .lean<JobRow[]>();

      const jobIds = jobDocs.map((j) => j.id);
      const [matches, coverLetters] = await Promise.all([
        JobMatchModel.find({ job_id: { $in: jobIds } })
          .select('job_id match_percentage call_probability will_get_call')
          .lean<JobMatchRow[]>(),
        CoverLetterModel.find({ job_id: { $in: jobIds } })
          .select('job_id')
          .lean<Array<{ job_id: number }>>(),
      ]);

      const matchMap = new Map(matches.map((m) => [m.job_id, m]));
      const coverSet = new Set(coverLetters.map((c) => c.job_id));

      const rows = jobDocs.map((j) => {
        const m = matchMap.get(j.id);
        return {
          id: j.id,
          title: j.title,
          company: j.company,
          location: j.location,
          salary: j.salary,
          job_type: j.job_type,
          apply_url: j.apply_url,
          status: j.status,
          chatgpt_summary: j.chatgpt_summary,
          created_at: j.created_at,
          match_percentage: m?.match_percentage ?? null,
          call_probability: m?.call_probability ?? null,
          will_get_call: m?.will_get_call ?? null,
          has_cover_letter: coverSet.has(j.id) ? 1 : 0,
        };
      });

      return textResponse({ count: rows.length, jobs: rows });
    }
  );

  server.tool(
    'get_job',
    'Get full details of a stored job by job_id, including full JD, links, match analysis, and cover letter.',
    {
      job_id: z.number().int().positive(),
    },
    async ({ job_id }) => {
      await connectDb();
      const job = await JobModel.findOne({ id: job_id }).lean<JobRow>();
      if (!job) {
        return textResponse({ error: `Job #${job_id} not found.` });
      }
      const [match, coverLetter, rawVersionMatches, rawResumeVersions] = await Promise.all([
        JobMatchModel.findOne({ job_id }).lean<JobMatchRow>(),
        CoverLetterModel.findOne({ job_id }).lean<CoverLetterRow>(),
        JobVersionMatchModel.find({ job_id }).sort({ version: 1 }).lean<JobVersionMatchRow[]>(),
        listResumeVersions(job_id),
      ]);

      const versionMatches = rawVersionMatches.map((vm) => ({
        ...vm,
        gaps: safeJsonParse<string[]>(vm.gaps_json, []),
        suggestions: safeJsonParse<string[]>(vm.suggestions_json, []),
      }));

      const resumeVersions = rawResumeVersions.map((v) => ({
        version: v.version,
        created_by: v.created_by,
        is_selected: v.is_selected,
        page_count: v.page_count,
        change_summary: v.change_summary,
        tex_content: v.tex_content,
      }));

      return textResponse({
        job: {
          ...job,
          links: safeJsonParse<JobLink[]>(job.links_json, []),
        },
        match: match
          ? {
              ...match,
              gaps: safeJsonParse<string[]>(match.gaps_json, []),
              suggestions: safeJsonParse<string[]>(match.suggestions_json, []),
            }
          : null,
        version_matches: versionMatches,
        resume_versions: resumeVersions,
        cover_letter: coverLetter || null,
      });
    }
  );

  server.tool(
    'get_resume',
    'Fetch the primary active resume AND all other uploaded resumes marked as AI context from the application database for job matching, cover letter generation, and per-job LaTeX resume tailoring.',
    {},
    async () => {
      const [resume, contextResumes] = await Promise.all([
        getActiveResume(),
        getContextResumes(),
      ]);
      const primary = resume || contextResumes[0];
      if (!primary) {
        return textResponse({
          error: 'No resume uploaded yet. Please upload a resume (.tex, .pdf, .docx, or .txt) in the web application first.',
        });
      }
      return textResponse({
        id: primary.id,
        filename: primary.filename,
        uploaded_at: primary.created_at,
        has_tex: Boolean(primary.tex_content),
        tex_content: primary.tex_content || null,
        text: primary.extracted_text,
        context_resumes_count: contextResumes.length,
        context_resumes: contextResumes.map((r) => ({
          id: r.id,
          filename: r.filename,
          role_label: r.role_label || '',
          is_primary: r.is_active === 1,
          has_tex: Boolean(r.tex_content),
          tex_content: r.tex_content || null,
          text: r.extracted_text,
        })),
        tailoring_rules: primary.tex_content
          ? 'Use ALL context_resumes as factual background (projects, skills, achievements) when tailoring, while applying patches onto the primary (is_primary: true) .tex template (v0) via sync_tailored_resume so layout and the 1-page limit are preserved.'
          : 'Use ALL context_resumes as factual background for matching and cover letters.',
      });
    }
  );

  server.tool(
    'sync_job_match',
    'Store or update the resume-to-job match analysis (match percentage, call probability / confidence score, verdict, summary, gaps, and suggestions) for a specific resume version (v0, v1, v2...) in the application database.',
    {
      job_id: z.number().int().positive(),
      version: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('Resume version number (0 = Original, 1 = v1, etc.). Defaults to the selected version or 0.'),
      match_percentage: z.number().int().min(0).max(100).describe('Overall resume-to-job match %'),
      call_probability: z
        .number()
        .int()
        .min(0)
        .max(100)
        .describe('Confidence score / probability (0-100) of getting an interview call'),
      will_get_call: z
        .string()
        .min(1)
        .describe('Short verdict, e.g. "Likely", "Possible", or "Unlikely"'),
      summary: z.string().min(1).describe('Detailed match summary and reasoning'),
      gaps: z.array(z.string()).default([]).describe('Identified skill or experience gaps'),
      suggestions: z
        .array(z.string())
        .default([])
        .describe('Actionable suggestions to improve chances'),
    },
    async ({
      job_id,
      version,
      match_percentage,
      call_probability,
      will_get_call,
      summary,
      gaps,
      suggestions,
    }) => {
      await connectDb();
      const job = await JobModel.findOne({ id: job_id })
        .select('id status')
        .lean<{ id: number; status: string }>();
      if (!job) {
        return textResponse({ error: `Job #${job_id} not found.` });
      }
      const activeResume = await getActiveResume();
      const versions = await listResumeVersions(job_id);
      const selectedVersion =
        version !== undefined
          ? version
          : versions.find((v) => v.is_selected === 1)?.version ?? 0;

      const now = nowUtcStr();
      const gapsJson = JSON.stringify(gaps);
      const suggestionsJson = JSON.stringify(suggestions);

      const existingVm = await JobVersionMatchModel.findOne({
        job_id,
        version: selectedVersion,
      }).lean();
      if (existingVm) {
        await JobVersionMatchModel.updateOne(
          { job_id, version: selectedVersion },
          {
            $set: {
              match_percentage,
              call_probability,
              will_get_call: will_get_call.trim(),
              summary: summary.trim(),
              gaps_json: gapsJson,
              suggestions_json: suggestionsJson,
              synced_at: now,
            },
          }
        );
      } else {
        await JobVersionMatchModel.create({
          id: await getNextSeq('job_version_matches'),
          job_id,
          version: selectedVersion,
          match_percentage,
          call_probability,
          will_get_call: will_get_call.trim(),
          summary: summary.trim(),
          gaps_json: gapsJson,
          suggestions_json: suggestionsJson,
          synced_at: now,
        });
      }

      const existingMatch = await JobMatchModel.findOne({ job_id }).lean();
      if (existingMatch) {
        await JobMatchModel.updateOne(
          { job_id },
          {
            $set: {
              resume_id: activeResume?.id ?? null,
              match_percentage,
              call_probability,
              will_get_call: will_get_call.trim(),
              summary: summary.trim(),
              gaps_json: gapsJson,
              suggestions_json: suggestionsJson,
              synced_at: now,
            },
          }
        );
      } else {
        await JobMatchModel.create({
          id: await getNextSeq('job_matches'),
          job_id,
          resume_id: activeResume?.id ?? null,
          match_percentage,
          call_probability,
          will_get_call: will_get_call.trim(),
          summary: summary.trim(),
          gaps_json: gapsJson,
          suggestions_json: suggestionsJson,
          synced_at: now,
        });
      }

      if (job.status === 'saved') {
        await JobModel.updateOne({ id: job_id }, { $set: { status: 'analyzed', updated_at: now } });
      }

      return textResponse({
        message: `Synced match analysis for Job #${job_id} (resume v${selectedVersion}).`,
        job_id,
        version: selectedVersion,
        match_percentage,
        call_probability,
        will_get_call,
      });
    }
  );

  server.tool(
    'sync_cover_letter',
    'Store or update a tailored cover letter for a specific job in the application database so the user can review and edit it.',
    {
      job_id: z.number().int().positive(),
      content: z.string().min(1).describe('Full cover letter text'),
      subject_suggestion: z
        .string()
        .optional()
        .describe('Suggested email subject line for applying to this job'),
    },
    async ({ job_id, content, subject_suggestion }) => {
      await connectDb();
      const job = await JobModel.findOne({ id: job_id })
        .select('id status')
        .lean<{ id: number; status: string }>();
      if (!job) {
        return textResponse({ error: `Job #${job_id} not found.` });
      }

      const now = nowUtcStr();
      const trimmedSubject = (subject_suggestion || '').trim();
      const existingCl = await CoverLetterModel.findOne({ job_id }).lean<CoverLetterRow>();

      if (existingCl) {
        await CoverLetterModel.updateOne(
          { job_id },
          {
            $set: {
              subject_suggestion: trimmedSubject || existingCl.subject_suggestion,
              content: content.trim(),
              version: existingCl.version + 1,
              updated_by: 'chatgpt',
              updated_at: now,
            },
          }
        );
      } else {
        await CoverLetterModel.create({
          id: await getNextSeq('cover_letters'),
          job_id,
          subject_suggestion: trimmedSubject,
          content: content.trim(),
          version: 1,
          updated_by: 'chatgpt',
          created_at: now,
          updated_at: now,
        });
      }

      if (job.status === 'saved' || job.status === 'analyzed') {
        await JobModel.updateOne(
          { id: job_id },
          { $set: { status: 'cover_letter_ready', updated_at: now } }
        );
      }

      return textResponse({
        message: `Synced cover letter for Job #${job_id}. You can now edit it in the app or queue an email.`,
        job_id,
      });
    }
  );

  server.tool(
    'sync_tailored_resume',
    'Create a new tailored LaTeX resume version (v1, v2...) for a job while preserving v0 (Original). Call get_resume first to use ALL uploaded resumes (context_resumes) as factual context, then apply minimalistic patches ({ find, replace, reason }) onto the Primary .tex template (v0) or provide tex_content. Hard rule: strictly <= 1 page. Soft rules (length within ±5%, same bullet count, <=30% lines changed) return advisory warnings unless allow_major_edits is true.',
    {
      job_id: z.number().int().positive(),
      patches: z
        .array(
          z.object({
            find: z.string().min(1).describe('Exact substring in the base .tex to replace'),
            replace: z.string().describe('Replacement text keeping similar length'),
            reason: z.string().optional().describe('Why this edit helps match the JD'),
          })
        )
        .optional()
        .describe('Preferred: minimalistic surgical replacements applied to v0 or base_version'),
      tex_content: z
        .string()
        .optional()
        .describe('Optional full tailored LaTeX source (used if patches are not provided)'),
      base_version: z
        .number()
        .int()
        .min(0)
        .optional()
        .default(0)
        .describe('Which version to apply patches onto (defaults to 0 = Original)'),
      change_summary: z
        .string()
        .optional()
        .describe('Brief summary of what was tailored for this job'),
      allow_major_edits: z
        .boolean()
        .optional()
        .default(false)
        .describe('Set true when the user explicitly asks for larger length/bullet changes'),
    },
    async ({
      job_id,
      patches,
      tex_content,
      base_version,
      change_summary,
      allow_major_edits,
    }) => {
      await connectDb();
      const job = await JobModel.findOne({ id: job_id })
        .select('id title company')
        .lean<{ id: number; title: string; company: string }>();
      if (!job) {
        return textResponse({ error: `Job #${job_id} not found.` });
      }

      const v0 = await ensureBaselineVersion(job_id, false);
      let finalTex = (tex_content || '').trim();
      const appliedPatches: LatexPatch[] = patches || [];

      if (appliedPatches.length > 0) {
        const versions = await listResumeVersions(job_id);
        const baseRow = versions.find((v) => v.version === base_version) || v0;
        if (!baseRow) {
          return textResponse({
            error: 'No master .tex resume found. Please upload your LaTeX resume in the app first.',
          });
        }
        const patched = applyLatexPatches(baseRow.tex_content, appliedPatches);
        if (patched.missingFinds.length > 0) {
          return textResponse({
            error: `Some patch 'find' strings were not found in v${baseRow.version}: ${patched.missingFinds.join(' | ')}`,
          });
        }
        finalTex = patched.tex;
      }

      if (!finalTex) {
        return textResponse({
          error: 'Provide either patches or tex_content to sync a tailored resume.',
        });
      }

      let res;
      try {
        res = await saveNewResumeVersion({
          jobId: job_id,
          texContent: finalTex,
          createdBy: 'chatgpt',
          changeSummary: change_summary,
          patches: appliedPatches,
          allowMajorEdits: allow_major_edits,
        });
      } catch (err) {
        return textResponse({
          error: err instanceof Error ? err.message : 'LaTeX compilation failed.',
        });
      }

      if (!res.ok || !res.versionRow) {
        return textResponse({
          error: res.error,
          page_count: res.pageCount,
          exceeds_one_page: true,
        });
      }

      return textResponse({
        message: `Synced v${res.versionRow.version} (1-page PDF) for Job #${job_id} (${job.title} at ${job.company}).`,
        job_id,
        version: res.versionRow.version,
        page_count: res.versionRow.page_count,
        metrics_vs_v0: {
          char_delta: res.delta?.charDelta ?? 0,
          char_delta_pct: res.delta?.charDeltaPct ?? 0,
          bullet_delta: res.delta?.bulletDelta ?? 0,
          changed_line_ratio_pct: res.delta?.changedLineRatioPct ?? 0,
        },
        warnings: res.delta?.warnings ?? [],
      });
    }
  );

  server.tool(
    'update_job',
    'Edit or update an existing stored job record in the application database (title, company, JD, summary, links, status, location, salary, job_type, apply_url).',
    {
      job_id: z.number().int().positive().describe('ID of the job to update'),
      title: z.string().min(1).optional(),
      company: z.string().min(1).optional(),
      description: z.string().min(1).optional().describe('Updated job description (JD)'),
      chatgpt_summary: z.string().optional(),
      apply_url: z.string().optional(),
      links: z
        .array(
          z.object({
            label: z.string(),
            url: z.string(),
          })
        )
        .optional()
        .describe('Updated list of necessary links (replaces existing links when provided)'),
      location: z.string().optional(),
      salary: z.string().optional(),
      job_type: z.string().optional(),
      hr_email: z
        .string()
        .optional()
        .describe('Primary HR / Careers email (or fallback contact email) found by ChatGPT'),
      discovered_emails: z
        .array(
          z.object({
            email: z.string(),
            category: z.enum(['hr_career', 'fallback']).optional().default('fallback'),
            source: z.string().optional().default('chatgpt'),
          })
        )
        .optional()
        .describe('All email addresses found for this job/company'),
      status: z
        .enum(['saved', 'analyzed', 'cover_letter_ready', 'queued', 'applied', 'archived'])
        .optional(),
    },
    async ({
      job_id,
      title,
      company,
      description,
      chatgpt_summary,
      apply_url,
      links,
      location,
      salary,
      job_type,
      hr_email,
      discovered_emails,
      status,
    }) => {
      await connectDb();
      const existing = await JobModel.findOne({ id: job_id }).lean<JobRow>();
      if (!existing) {
        return textResponse({ error: `Job #${job_id} not found.` });
      }

      const updated = (await JobModel.findOneAndUpdate(
        { id: job_id },
        {
          $set: {
            title: title !== undefined ? title.trim() : existing.title,
            company: company !== undefined ? company.trim() : existing.company,
            description: description !== undefined ? description.trim() : existing.description,
            chatgpt_summary:
              chatgpt_summary !== undefined ? chatgpt_summary.trim() : existing.chatgpt_summary,
            apply_url: apply_url !== undefined ? apply_url.trim() : existing.apply_url,
            links_json: links !== undefined ? JSON.stringify(links) : existing.links_json,
            location: location !== undefined ? location.trim() : existing.location,
            salary: salary !== undefined ? salary.trim() : existing.salary,
            job_type: job_type !== undefined ? job_type.trim() : existing.job_type,
            hr_email: hr_email !== undefined ? hr_email.trim() : existing.hr_email,
            discovered_emails_json:
              discovered_emails !== undefined
                ? JSON.stringify(discovered_emails)
                : existing.discovered_emails_json,
            status: status !== undefined ? status : existing.status,
            updated_at: nowUtcStr(),
          },
        },
        { returnDocument: 'after', lean: true }
      )) as JobRow;

      return textResponse({
        message: `Updated Job #${job_id} (${updated.title} at ${updated.company}).`,
        job: {
          ...updated,
          links: safeJsonParse<JobLink[]>(updated.links_json, []),
        },
      });
    }
  );

  server.tool(
    'find_job_email',
    'Find the HR / Careers email ID for a stored job (falling back to any other valid company contact email if HR/Careers is not found) and save it on the job record.',
    {
      job_id: z.number().int().positive().describe('Stored job ID'),
      company_website: z
        .string()
        .optional()
        .describe('Optional company website URL to speed up email lookup'),
    },
    async ({ job_id, company_website }) => {
      await connectDb();
      const job = await JobModel.findOne({ id: job_id }).lean<JobRow>();
      if (!job) {
        return textResponse({ error: `Job #${job_id} not found.` });
      }

      const result = await findCompanyEmailForJob({
        company: job.company,
        description: job.description,
        chatgpt_summary: job.chatgpt_summary,
        apply_url: job.apply_url,
        links: safeJsonParse<JobLink[]>(job.links_json, []),
        company_website,
      });

      if (result.best_email || result.all_emails.length > 0) {
        await JobModel.updateOne(
          { id: job_id },
          {
            $set: {
              hr_email: result.best_email || job.hr_email,
              discovered_emails_json: JSON.stringify(result.all_emails),
              updated_at: nowUtcStr(),
            },
          }
        );
      }

      return textResponse({
        job_id,
        company: job.company,
        ...result,
      });
    }
  );

  server.tool(
    'queue_email',
    'Queue or schedule a job application email in the application database with cover letter and resume attached. The user can edit it in the app before sending.',
    {
      job_id: z.number().int().positive().optional().describe('Related job ID if applicable'),
      to_email: z.string().email().describe('Recipient email address (recruiter or hiring email)'),
      subject: z.string().min(1).describe('Email subject line'),
      body: z
        .string()
        .optional()
        .describe('Email body text. If omitted and job_id has a cover letter, uses the cover letter.'),
      attach_resume: z.boolean().optional().default(true),
      attach_cover_letter: z.boolean().optional().default(true),
      scheduled_at: z
        .string()
        .optional()
        .describe(
          'Optional ISO 8601 datetime string (e.g. "2026-12-06T09:00:00+05:30") to schedule automatic Gmail SMTP send'
        ),
    },
    async ({
      job_id,
      to_email,
      subject,
      body,
      attach_resume,
      attach_cover_letter,
      scheduled_at,
    }) => {
      ensureEmailSchedulerRunning();
      await connectDb();
      let finalBody = (body || '').trim();
      if (!finalBody && job_id) {
        const cl = await CoverLetterModel.findOne({ job_id })
          .select('content')
          .lean<{ content: string }>();
        if (cl?.content) {
          finalBody = cl.content;
        }
      }
      if (!finalBody) {
        return textResponse({
          error: 'Email body is empty and no synced cover letter was found for this job_id.',
        });
      }

      let normalizedScheduledAt: string | null = null;
      if (scheduled_at && scheduled_at.trim()) {
        const d = new Date(scheduled_at.trim());
        if (Number.isNaN(d.getTime())) {
          return textResponse({ error: `Invalid scheduled_at datetime: ${scheduled_at}` });
        }
        normalizedScheduledAt = d.toISOString();
      }

      const status = normalizedScheduledAt ? 'scheduled' : 'queued';
      const activeResume = await getActiveResume();
      const now = nowUtcStr();
      const emailId = await getNextSeq('email_queue');

      await EmailQueueModel.create({
        id: emailId,
        job_id: job_id ?? null,
        resume_id: activeResume?.id ?? null,
        to_email: to_email.trim(),
        subject: subject.trim(),
        body: finalBody,
        attach_resume: attach_resume ? 1 : 0,
        attach_cover_letter: attach_cover_letter ? 1 : 0,
        status,
        scheduled_at: normalizedScheduledAt,
        queued_by: 'chatgpt',
        created_at: now,
        updated_at: now,
      });

      if (job_id) {
        await JobModel.updateOne(
          { id: job_id, status: { $ne: 'applied' } },
          { $set: { status: 'queued', updated_at: now } }
        );
      }

      return textResponse({
        message: normalizedScheduledAt
          ? `Scheduled email #${emailId} to ${to_email} for ${normalizedScheduledAt}.`
          : `Queued email #${emailId} to ${to_email}. You can review, edit, and send it from the Email Queue in the app.`,
        email_id: emailId,
        status,
        scheduled_at: normalizedScheduledAt,
        attach_resume,
        attach_cover_letter,
      });
    }
  );

  return server;
}
