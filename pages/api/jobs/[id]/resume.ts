import type { NextApiRequest, NextApiResponse } from 'next';
import {
  connectDb,
  JobModel,
  safeJsonParse,
  toBuffer,
  type JobResumeVersionRow,
  type JobRow,
} from '@/lib/db';
import {
  deleteResumeVersion,
  ensureBaselineVersion,
  listResumeVersions,
  saveNewResumeVersion,
  selectResumeVersion,
} from '@/lib/resumeVersions';
import { downloadStoredFile } from '@/lib/storage';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await connectDb();
  const jobId = Number(req.query.id);
  if (!Number.isFinite(jobId)) {
    res.status(400).json({ error: 'Invalid job id' });
    return;
  }

  const job = await JobModel.findOne({ id: jobId })
    .select('id title company')
    .lean<Pick<JobRow, 'id' | 'title' | 'company'>>();
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }

  if (req.method === 'GET') {
    const requestedVersion =
      req.query.version !== undefined ? Number(req.query.version) : undefined;

    if (requestedVersion === 0) {
      await ensureBaselineVersion(jobId, true);
    }

    const versions = await listResumeVersions(jobId);
    let target: JobResumeVersionRow | undefined;

    if (requestedVersion !== undefined && Number.isFinite(requestedVersion)) {
      target = versions.find((v) => v.version === requestedVersion);
    } else {
      target = versions.find((v) => v.is_selected === 1) || versions[versions.length - 1];
    }

    if (!target) {
      res.status(404).json({ error: 'No resume version found for this job' });
      return;
    }

    if (target.version === 0 && !target.pdf_path && !toBuffer(target.pdf_data)) {
      const compiledV0 = await ensureBaselineVersion(jobId, true);
      if (compiledV0) target = compiledV0;
    }

    const companySlug = job.company.replace(/[^a-zA-Z0-9_-]+/g, '_');
    if (req.query.format === 'tex') {
      res.setHeader('Content-Type', 'application/x-tex; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Resume_${companySlug}_v${target.version}.tex"`
      );
      res.status(200).send(target.tex_content);
      return;
    }

    const pdfBytes =
      (target.pdf_path ? await downloadStoredFile(target.pdf_path) : null) ||
      toBuffer(target.pdf_data);

    if (!pdfBytes) {
      res.status(404).json({ error: 'Compiled PDF not found for this version.' });
      return;
    }

    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="Resume_${companySlug}_v${target.version}.pdf"`
    );
    res.status(200).send(pdfBytes);
    return;
  }

  if (req.method === 'PUT') {
    const { tex_content, change_summary = '', allow_major_edits = false } = req.body ?? {};
    if (typeof tex_content !== 'string' || !tex_content.trim()) {
      res.status(400).json({ error: 'LaTeX tex_content is required' });
      return;
    }

    try {
      const saved = await saveNewResumeVersion({
        jobId,
        texContent: tex_content,
        createdBy: 'user',
        changeSummary: String(change_summary),
        allowMajorEdits: Boolean(allow_major_edits),
      });

      if (!saved.ok || !saved.versionRow) {
        res.status(400).json({
          error: saved.error,
          page_count: saved.pageCount,
        });
        return;
      }

      const { pdf_data: _omit, ...versionData } = saved.versionRow;
      res.status(200).json({
        ...versionData,
        patches: safeJsonParse(saved.versionRow.patches_json, []),
        warnings: safeJsonParse(saved.versionRow.warnings_json, []),
        delta: saved.delta,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'LaTeX compilation failed',
      });
    }
    return;
  }

  if (req.method === 'POST') {
    const { action, version } = req.body ?? {};
    if (action === 'select' && Number.isFinite(Number(version))) {
      try {
        const selected = await selectResumeVersion(jobId, Number(version));
        const { pdf_data: _omit, ...rest } = selected;
        res.status(200).json(rest);
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'Version not found' });
      }
      return;
    }
    if (action === 'init_v0') {
      const v0 = await ensureBaselineVersion(jobId, true);
      if (v0) {
        const { pdf_data: _omit, ...rest } = v0;
        res.status(200).json(rest);
      } else {
        res.status(200).json(null);
      }
      return;
    }
    res.status(400).json({ error: 'Invalid action' });
    return;
  }

  if (req.method === 'DELETE') {
    const ver = Number(req.query.version ?? req.body?.version);
    if (!Number.isFinite(ver)) {
      res.status(400).json({ error: 'Valid version query param is required' });
      return;
    }
    try {
      const result = await deleteResumeVersion(jobId, ver);
      res.status(200).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete version' });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
