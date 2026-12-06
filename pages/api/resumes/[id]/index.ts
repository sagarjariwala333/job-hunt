import fs from 'node:fs';
import type { NextApiRequest, NextApiResponse } from 'next';
import { connectDb, ResumeModel, type ResumeRow } from '@/lib/db';
import { extractTextFromLatex } from '@/lib/resumeMetrics';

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

    const updated = await ResumeModel.findOneAndUpdate(
      { id },
      { $set: { tex_content: trimmedTex, extracted_text: extracted, file_data: texBuffer } },
      { returnDocument: 'after', lean: true }
    )
      .select('-file_data')
      .lean<ResumeRow>();

    if (existing.stored_path && fs.existsSync(existing.stored_path)) {
      try {
        fs.writeFileSync(existing.stored_path, trimmedTex, 'utf8');
      } catch {
        // ignore disk write errors if file is locked
      }
    }

    res.status(200).json(updated);
    return;
  }

  if (req.method !== 'DELETE') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const existing = await ResumeModel.findOne({ id }).lean<ResumeRow>();
  if (existing) {
    if (existing.stored_path && fs.existsSync(existing.stored_path)) {
      fs.unlinkSync(existing.stored_path);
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
