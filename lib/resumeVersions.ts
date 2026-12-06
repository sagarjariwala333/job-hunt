import {
  connectDb,
  getActiveResume,
  getNextSeq,
  JobResumeModel,
  JobResumeVersionModel,
  JobVersionMatchModel,
  nowUtcStr,
  type JobResumeVersionRow,
} from './db';
import { compileLatexBuffer } from './latexCompiler';
import {
  analyzeDeltaAgainstBaseline,
  computeLatexMetrics,
  type DeltaAnalysis,
  type LatexPatch,
} from './resumeMetrics';
import { deleteStoredFile, uploadStoredFile } from './storage';

async function syncSelectedToJobResumes(row: JobResumeVersionRow): Promise<void> {
  await connectDb();
  const now = nowUtcStr();
  const existing = await JobResumeModel.findOne({ job_id: row.job_id }).lean();

  if (existing) {
    await JobResumeModel.updateOne(
      { job_id: row.job_id },
      {
        $set: {
          base_resume_id: row.base_resume_id,
          tex_content: row.tex_content,
          pdf_path: row.pdf_path,
          pdf_data: null,
          page_count: row.page_count,
          change_summary: row.change_summary,
          updated_by: row.created_by,
          version: row.version,
          updated_at: now,
        },
      }
    );
  } else {
    const id = await getNextSeq('job_resumes');
    await JobResumeModel.create({
      id,
      job_id: row.job_id,
      base_resume_id: row.base_resume_id,
      tex_content: row.tex_content,
      pdf_path: row.pdf_path,
      pdf_data: null,
      page_count: row.page_count,
      change_summary: row.change_summary,
      updated_by: row.created_by,
      version: row.version,
      created_at: now,
      updated_at: now,
    });
  }
}

/**
 * Ensures Version 0 (original master resume) exists for a job.
 */
export async function ensureBaselineVersion(
  jobId: number,
  compileIfMissing = false
): Promise<JobResumeVersionRow | null> {
  await connectDb();
  const existingV0 = await JobResumeVersionModel.findOne({
    job_id: jobId,
    version: 0,
  }).lean<JobResumeVersionRow>();

  if (existingV0) {
    if (compileIfMissing && !existingV0.pdf_path && !existingV0.pdf_data) {
      try {
        const { pdfBuffer, pageCount } = await compileLatexBuffer(existingV0.tex_content);
        const pdfPath = await uploadStoredFile(
          `tailored/job_${jobId}_v0.pdf`,
          pdfBuffer,
          'application/pdf'
        );
        await JobResumeVersionModel.updateOne(
          { id: existingV0.id },
          { $set: { pdf_path: pdfPath, pdf_data: null, page_count: pageCount } }
        );
        existingV0.pdf_path = pdfPath;
        existingV0.page_count = pageCount;
      } catch {
        // Ignore if compilation fails for v0
      }
    }
    return existingV0;
  }

  const activeResume = await getActiveResume();
  if (!activeResume?.tex_content) {
    return null;
  }

  const metrics = computeLatexMetrics(activeResume.tex_content);
  let pdfPath = '';
  let pageCount = 1;

  if (compileIfMissing) {
    try {
      const compiled = await compileLatexBuffer(activeResume.tex_content);
      pdfPath = await uploadStoredFile(
        `tailored/job_${jobId}_v0.pdf`,
        compiled.pdfBuffer,
        'application/pdf'
      );
      pageCount = compiled.pageCount;
    } catch {
      pdfPath = '';
    }
  }

  const hasAnyVersion = await JobResumeVersionModel.exists({ job_id: jobId });
  const id = await getNextSeq('job_resume_versions');
  const createdDoc = await JobResumeVersionModel.create({
    id,
    job_id: jobId,
    base_resume_id: activeResume.id,
    version: 0,
    tex_content: activeResume.tex_content,
    pdf_path: pdfPath,
    pdf_data: null,
    page_count: pageCount,
    visible_chars: metrics.visibleChars,
    bullet_count: metrics.bulletCount,
    change_summary: 'Original master resume (v0)',
    patches_json: '[]',
    warnings_json: '[]',
    created_by: 'original',
    is_selected: hasAnyVersion ? 0 : 1,
    created_at: nowUtcStr(),
  });

  const created = createdDoc.toObject() as JobResumeVersionRow;
  if (!hasAnyVersion && created.pdf_path) {
    await syncSelectedToJobResumes(created);
  }

  return created;
}

export async function listResumeVersions(jobId: number): Promise<JobResumeVersionRow[]> {
  await connectDb();
  return JobResumeVersionModel.find({ job_id: jobId })
    .sort({ version: 1 })
    .lean<JobResumeVersionRow[]>();
}

export async function selectResumeVersion(
  jobId: number,
  version: number
): Promise<JobResumeVersionRow> {
  await connectDb();
  const target = await JobResumeVersionModel.findOne({
    job_id: jobId,
    version,
  }).lean<JobResumeVersionRow>();
  if (!target) {
    throw new Error(`Version v${version} not found for Job #${jobId}`);
  }

  await JobResumeVersionModel.updateMany({ job_id: jobId }, { $set: { is_selected: 0 } });
  await JobResumeVersionModel.updateOne({ id: target.id }, { $set: { is_selected: 1 } });

  const updated = (await JobResumeVersionModel.findOne({
    id: target.id,
  }).lean<JobResumeVersionRow>())!;
  await syncSelectedToJobResumes(updated);
  return updated;
}

export async function saveNewResumeVersion(params: {
  jobId: number;
  texContent: string;
  createdBy: 'chatgpt' | 'user';
  changeSummary?: string;
  patches?: LatexPatch[];
  allowMajorEdits?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  pageCount?: number;
  versionRow?: JobResumeVersionRow;
  delta?: DeltaAnalysis;
}> {
  if (!params.texContent.trim()) {
    return { ok: false, error: 'LaTeX content cannot be empty.', pageCount: 0 };
  }

  await connectDb();
  const v0 = await ensureBaselineVersion(params.jobId, false);

  const maxRow = await JobResumeVersionModel.findOne({ job_id: params.jobId })
    .sort({ version: -1 })
    .select('version')
    .lean<{ version: number }>();
  const nextVersion = Math.max(1, (maxRow?.version ?? 0) + 1);

  const { pdfBuffer, pageCount } = await compileLatexBuffer(params.texContent);
  if (pageCount > 1) {
    return {
      ok: false,
      pageCount,
      error: `PAGE_LIMIT_EXCEEDED: Compiled resume is ${pageCount} pages. It must NEVER exceed 1 page. Please shorten bullets, summary, or spacing and re-compile.`,
    };
  }

  const pdfPath = await uploadStoredFile(
    `tailored/job_${params.jobId}_v${nextVersion}.pdf`,
    pdfBuffer,
    'application/pdf'
  );

  const metrics = computeLatexMetrics(params.texContent);
  const delta = v0
    ? analyzeDeltaAgainstBaseline(v0.tex_content, params.texContent, Boolean(params.allowMajorEdits))
    : {
        charDelta: 0,
        charDeltaPct: 0,
        bulletDelta: 0,
        changedLines: 0,
        changedLineRatioPct: 0,
        warnings: [],
      };

  const activeResume = await getActiveResume();
  await JobResumeVersionModel.updateMany({ job_id: params.jobId }, { $set: { is_selected: 0 } });

  const id = await getNextSeq('job_resume_versions');
  const createdDoc = await JobResumeVersionModel.create({
    id,
    job_id: params.jobId,
    base_resume_id: activeResume?.id ?? v0?.base_resume_id ?? null,
    version: nextVersion,
    tex_content: params.texContent.trim(),
    pdf_path: pdfPath,
    pdf_data: null,
    page_count: pageCount,
    visible_chars: metrics.visibleChars,
    bullet_count: metrics.bulletCount,
    change_summary: (params.changeSummary || '').trim(),
    patches_json: JSON.stringify(params.patches || []),
    warnings_json: JSON.stringify(delta.warnings),
    created_by: params.createdBy,
    is_selected: 1,
    created_at: nowUtcStr(),
  });

  const created = createdDoc.toObject() as JobResumeVersionRow;
  await syncSelectedToJobResumes(created);

  return {
    ok: true,
    pageCount,
    versionRow: created,
    delta,
  };
}

export async function deleteResumeVersion(
  jobId: number,
  version: number
): Promise<{ ok: boolean; nextSelectedVersion: number | null }> {
  if (version === 0) {
    throw new Error('Cannot delete v0 (Original) baseline.');
  }

  await connectDb();
  const target = await JobResumeVersionModel.findOne({
    job_id: jobId,
    version,
  }).lean<JobResumeVersionRow>();
  if (!target) {
    throw new Error(`Version v${version} not found for Job #${jobId}`);
  }

  if (target.pdf_path) {
    await deleteStoredFile(target.pdf_path).catch(() => {});
  }

  await Promise.all([
    JobResumeVersionModel.deleteOne({ id: target.id }),
    JobVersionMatchModel.deleteOne({ job_id: jobId, version }),
  ]);

  const remaining = await JobResumeVersionModel.find({ job_id: jobId })
    .sort({ version: -1 })
    .lean<JobResumeVersionRow[]>();

  let nextSelectedVersion: number | null = null;
  if (target.is_selected === 1) {
    const fallback = remaining[0];
    if (fallback) {
      await JobResumeVersionModel.updateOne({ id: fallback.id }, { $set: { is_selected: 1 } });
      fallback.is_selected = 1;
      await syncSelectedToJobResumes(fallback);
      nextSelectedVersion = fallback.version;
    } else {
      await JobResumeModel.deleteOne({ job_id: jobId });
    }
  } else {
    const currentSelected = remaining.find((v) => v.is_selected === 1) || remaining[0];
    nextSelectedVersion = currentSelected ? currentSelected.version : null;
  }

  return { ok: true, nextSelectedVersion };
}
