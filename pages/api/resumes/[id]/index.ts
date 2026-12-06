import type { NextApiRequest, NextApiResponse } from 'next';
import { connectDb, ResumeModel, type ResumeRow } from '@/lib/db';
import { extractTextFromLatex } from '@/lib/resumeMetrics';
import { deleteStoredFile, uploadStoredFile } from '@/lib/storage';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await connectDb();
  const id = Number(req.query.id);

  if (req.method === 'PUT') {
    const existing = await ResumeModel.findOne({ id }).lean<ResumeRow>();
    if (!existing) {
      res.status(404).json({ error: 'Resume not found' });
      return;
    }

    const { tex_content } = req.body ?? {};
    if (typeof tex_content !== 'string' || !tex_content.trim()) {
      res.status(400).json({ error: 'tex_content is required' });
      return;
    }

    const trimmedTex = tex_content.trim();
    const extracted = extractTextFromLatex(trimmedTex) || trimmedTex;
    const texBuffer = Buffer.from(trimmedTex, 'utf8');
    const safeName = existing.filename.replace(/[^a-zA-Z0-9._-]+/g, '_');
    const objectKey = existing.stored_path?.startsWith('sb://')
      ? existing.stored_path.slice('sb://'.length)
      : `resumes/${existing.id}_${safeName}`;
    const storedPath = await uploadStoredFile(objectKey, texBuffer, existing.mime_type || 'text/plain');

    const updated = await ResumeModel.findOneAndUpdate(
      { id },
      {
        $set: {
          tex_content: trimmedTex,
          extracted_text: extracted,
          stored_path: storedPath,
          file_data: null,
        },
      },
      { returnDocument: 'after', lean: true }
    )
      .select('-file_data')
      .lean<ResumeRow>();

    res.status(200).json(updated);
    return;
  }

  if (req.method === 'PATCH') {
    const existing = await ResumeModel.findOne({ id }).lean<ResumeRow>();
    if (!existing) {
      res.status(404).json({ error: 'Resume not found' });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (req.body?.include_in_context !== undefined) {
      updates.include_in_context = req.body.include_in_context ? 1 : 0;
    }
    if (typeof req.body?.role_label === 'string') {
      updates.role_label = req.body.role_label.trim();
    }

    const updated = await ResumeModel.findOneAndUpdate(
      { id },
      { $set: updates },
      { returnDocument: 'after', lean: true }
    )
      .select('-file_data')
      .lean<ResumeRow>();

    res.status(200).json(updated);
    return;
  }

  if (req.method !== 'DELETE') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const existing = await ResumeModel.findOne({ id }).lean<ResumeRow>();
  if (existing) {
    if (existing.stored_path) {
      await deleteStoredFile(existing.stored_path);
    }
    await ResumeModel.deleteOne({ id });
    if (existing.is_active) {
      const latest = await ResumeModel.findOne({}).sort({ id: -1 }).select('id').lean<{ id: number }>();
      if (latest) {
        await ResumeModel.updateOne({ id: latest.id }, { $set: { is_active: 1 } });
      }
    }
  }
  res.status(200).json({ ok: true });
}
