import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileText, Trash2, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import type { ResumeItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';

interface ResumesViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const ResumesView: React.FC<ResumesViewProps> = ({ onNotify }) => {
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [selected, setSelected] = useState<ResumeItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewMode, setPreviewMode] = useState<'text' | 'tex'>('tex');
  const [texDraft, setTexDraft] = useState('');
  const [savingTex, setSavingTex] = useState(false);

  const loadResumes = async () => {
    try {
      const list = await api.listResumes();
      setResumes(list);
      const active = list.find((r) => r.is_active === 1) || list[0] || null;
      setSelected(active);
      setTexDraft(active?.tex_content || '');
      if (active && !active.tex_content) {
        setPreviewMode('text');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load resumes', 'error');
    }
  };

  useEffect(() => {
    loadResumes();
  }, []);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      await api.uploadResume(file);
      onNotify(`Uploaded "${file.name}" and set as active resume!`);
      await loadResumes();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Resume upload failed', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleActivate = async (id: number) => {
    try {
      await api.activateResume(id);
      onNotify('Active resume updated');
      await loadResumes();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to activate resume', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this resume?')) return;
    try {
      await api.deleteResume(id);
      onNotify('Resume deleted');
      await loadResumes();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete resume', 'error');
    }
  };

  const handleSaveMasterTex = async () => {
    if (!selected) return;
    try {
      setSavingTex(true);
      const updated = await api.updateResumeTex(selected.id, texDraft);
      setSelected(updated);
      setResumes((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      onNotify('Master LaTeX saved!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save LaTeX', 'error');
    } finally {
      setSavingTex(false);
    }
  };

  const handleToggleContext = async (r: ResumeItem) => {
    const currentlyIncluded = r.include_in_context !== 0;
    try {
      const updated = await api.updateResumeMeta(r.id, {
        include_in_context: !currentlyIncluded,
      });
      setResumes((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (selected?.id === updated.id) setSelected(updated);
      onNotify(
        !currentlyIncluded
          ? `"${r.filename}" added to ChatGPT AI context`
          : `"${r.filename}" excluded from ChatGPT AI context`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update resume context', 'error');
    }
  };

  const contextCount = resumes.filter((r) => r.include_in_context !== 0).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-5 space-y-4">
        <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-primary/35 hover:border-primary rounded-2xl bg-white cursor-pointer transition-colors shadow-2xs">
          <Upload className="w-8 h-8 text-primary mb-2" />
          <span className="text-sm font-semibold text-foreground">
            {uploading ? 'Parsing resume...' : 'Upload Resume (TEX, PDF, DOCX, TXT)'}
          </span>
          <span className="text-xs text-muted-foreground mt-1 text-center">
            Upload your Overleaf <strong>.tex</strong> file for layout-preserved per-job tailoring
            (strictly 1 page)
          </span>
          <input
            type="file"
            accept=".tex,.pdf,.docx,.txt,.md"
            onChange={handleUpload}
            disabled={uploading}
            className="hidden"
          />
        </label>

        <div className="p-3 rounded-xl border border-border bg-secondary/50 text-xs text-foreground">
          <strong>Multi-Resume Context ({contextCount} active):</strong> Your{' '}
          <Badge variant="success">Primary</Badge> resume is used as the <code>v0</code> LaTeX
          template, while <strong>all</strong> resumes marked{' '}
          <Badge variant="default">In AI Context</Badge> are shared with ChatGPT via{' '}
          <code>get_resume</code> when tailoring.
        </div>

        <div className="space-y-2.5">
          {resumes.map((r) => (
            <div
              key={r.id}
              onClick={() => {
                setSelected(r);
                setTexDraft(r.tex_content || '');
                setPreviewMode(r.tex_content ? 'tex' : 'text');
              }}
              className={`p-4 rounded-xl border cursor-pointer transition-all bg-white ${
                selected?.id === r.id
                  ? 'border-primary ring-2 ring-primary/15 shadow-sm'
                  : 'border-border hover:border-primary/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-primary shrink-0" />
                  <span className="text-sm font-semibold text-foreground truncate">
                    {r.filename}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                  {Boolean(r.tex_content) && <Badge variant="secondary">LaTeX</Badge>}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleContext(r);
                    }}
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
                      r.include_in_context !== 0
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-white text-muted-foreground border-border hover:border-primary/40'
                    }`}
                  >
                    {r.include_in_context !== 0 ? 'In AI Context' : 'Excluded'}
                  </button>
                  {r.is_active ? (
                    <Badge variant="success">
                      <CheckCircle2 className="w-3 h-3" /> Primary
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-6 px-2 text-[11px]"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleActivate(r.id);
                      }}
                    >
                      Set Primary
                    </Button>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(r.id);
                    }}
                    className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-1">Uploaded {r.created_at}</p>
            </div>
          ))}
        </div>
      </div>

      <Card className="lg:col-span-7 p-6">
        {!selected ? (
          <div className="py-20 text-center text-muted-foreground text-sm">
            Upload a resume to preview the extracted text that ChatGPT sees via MCP.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">{selected.filename}</h3>
                <p className="text-xs text-muted-foreground">
                  Extracted text ({selected.extracted_text.length.toLocaleString()} characters)
                </p>
              </div>
              {selected.tex_content && (
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant={previewMode === 'text' ? 'default' : 'outline'}
                    onClick={() => setPreviewMode('text')}
                  >
                    Plain Text
                  </Button>
                  <Button
                    size="sm"
                    variant={previewMode === 'tex' ? 'default' : 'outline'}
                    onClick={() => setPreviewMode('tex')}
                  >
                    LaTeX (.tex)
                  </Button>
                </div>
              )}
            </div>
            {previewMode === 'tex' && selected.tex_content ? (
              <div className="space-y-3">
                <Textarea
                  rows={20}
                  value={texDraft}
                  onChange={(e) => setTexDraft(e.target.value)}
                  className="font-mono text-xs leading-relaxed"
                />
                <Button onClick={handleSaveMasterTex} disabled={savingTex}>
                  {savingTex ? 'Saving...' : 'Save Master LaTeX'}
                </Button>
              </div>
            ) : (
              <pre className="text-xs text-foreground/90 whitespace-pre-wrap font-mono bg-muted/50 border border-border rounded-xl p-4 max-h-[calc(100vh-260px)] overflow-y-auto leading-relaxed">
                {selected.extracted_text}
              </pre>
            )}
          </div>
        )}
      </Card>
    </div>
  );
};
