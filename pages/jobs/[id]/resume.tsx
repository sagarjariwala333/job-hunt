import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  GitCompare,
  History,
  Lightbulb,
  Mail,
  RefreshCw,
  Target,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { computeLineDiff } from '@/lib/resumeMetrics';
import type { JobDetail, ResumeVersion } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type ViewMode = 'editor' | 'diff' | 'compare_pdf' | 'match' | 'cover_letter';

function scoreColor(score: number): string {
  if (score >= 75) return 'text-emerald-700';
  if (score >= 50) return 'text-amber-700';
  return 'text-primary';
}

export default function TailoredResumePage() {
  const router = useRouter();
  const jobId = Number(router.query.id);

  const [job, setJob] = useState<JobDetail | null>(null);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [activeVer, setActiveVer] = useState<number>(0);
  const [viewMode, setViewMode] = useState<ViewMode>('editor');

  // Compare selectors
  const [leftVer, setLeftVer] = useState<number>(0);
  const [rightVer, setRightVer] = useState<number>(1);

  // Editor state
  const [tex, setTex] = useState('');
  const [summary, setSummary] = useState('');
  const [loading, setLoading] = useState(true);
  const [compiling, setCompiling] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState('');
  const [pdfNonce, setPdfNonce] = useState(Date.now());

  // Queue / Schedule Email modal state
  const [showQueueModal, setShowQueueModal] = useState(false);
  const [queueForm, setQueueForm] = useState({
    to_email: '',
    subject: '',
    body: '',
    resume_version: 0,
    attach_resume: true,
    attach_cover_letter: true,
    scheduled_at: '',
  });
  const [queueing, setQueueing] = useState(false);

  // Cover letter state
  const [clSubject, setClSubject] = useState('');
  const [clContent, setClContent] = useState('');
  const [savingCl, setSavingCl] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3000);
  };

  const loadJob = async (id: number, preferVersion?: number) => {
    try {
      setLoading(true);
      const d = await api.getJob(id);
      setJob(d);
      setClSubject(d.cover_letter?.subject_suggestion || `Application for ${d.title} - ${d.company}`);
      setClContent(d.cover_letter?.content || '');
      const list = d.resume_versions || [];
      setVersions(list);

      if (list.length > 0) {
        const selected =
          (preferVersion !== undefined ? list.find((v) => v.version === preferVersion) : undefined) ||
          list.find((v) => v.is_selected === 1) ||
          list[list.length - 1];

        setActiveVer(selected.version);
        setTex(selected.tex_content);
        setSummary(selected.change_summary || '');
        setLeftVer(list[0].version);
        setRightVer(selected.version !== list[0].version ? selected.version : list[list.length - 1].version);
      } else {
        setTex(d.tailored_resume?.tex_content || '');
        setSummary(d.tailored_resume?.change_summary || '');
      }
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load job');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (Number.isFinite(jobId) && jobId > 0) {
      loadJob(jobId);
    }
  }, [jobId]);

  const currentVersionObj = versions.find((v) => v.version === activeVer) || null;
  const v0Obj = versions.find((v) => v.version === 0) || null;

  const handleSwitchVersion = (verNum: number) => {
    const found = versions.find((v) => v.version === verNum);
    if (!found) return;
    setActiveVer(verNum);
    setTex(found.tex_content);
    setSummary(found.change_summary || '');
    setErrorMsg('');
    setPdfNonce(Date.now());
  };

  const handleSelectForEmail = async (verNum: number) => {
    if (!job) return;
    try {
      await api.selectResumeVersion(job.id, verNum);
      showToast(`v${verNum} set as active resume for Email Queue!`);
      await loadJob(job.id, verNum);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to select version');
    }
  };

  const handleDeleteVersion = async (verNum: number) => {
    if (!job || verNum === 0) return;
    if (!confirm(`Delete tailored resume version v${verNum}?`)) return;
    try {
      const res = await api.deleteResumeVersion(job.id, verNum);
      showToast(`Deleted resume version v${verNum}`);
      await loadJob(job.id, res.nextSelectedVersion ?? 0);
      setPdfNonce(Date.now());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete version');
    }
  };

  const openQueueModal = (verNum = activeVer) => {
    if (!job) return;
    setQueueForm({
      to_email: job.hr_email || '',
      subject:
        job.cover_letter?.subject_suggestion ||
        `Application for ${job.title} at ${job.company}`,
      body: job.cover_letter?.content || '',
      resume_version: verNum,
      attach_resume: true,
      attach_cover_letter: Boolean(job.cover_letter?.content),
      scheduled_at: '',
    });
    setShowQueueModal(true);
  };

  const handleQueueEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!job) return;
    try {
      setQueueing(true);
      if (queueForm.attach_resume && versions.some((v) => v.version === queueForm.resume_version)) {
        await api.selectResumeVersion(job.id, queueForm.resume_version);
      }
      await api.queueEmail({
        job_id: job.id,
        to_email: queueForm.to_email,
        subject: queueForm.subject,
        body: queueForm.body,
        attach_resume: queueForm.attach_resume,
        attach_cover_letter: queueForm.attach_cover_letter,
        scheduled_at: queueForm.scheduled_at
          ? new Date(queueForm.scheduled_at).toISOString()
          : null,
      });
      setShowQueueModal(false);
      showToast(
        queueForm.scheduled_at
          ? `Email scheduled with v${queueForm.resume_version} for ${new Date(
              queueForm.scheduled_at
            ).toLocaleString()}!`
          : `Email queued with resume v${queueForm.resume_version}!`
      );
      await loadJob(job.id, queueForm.resume_version);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to queue email');
    } finally {
      setQueueing(false);
    }
  };

  const handleSaveCoverLetter = async () => {
    if (!job) return;
    if (!clContent.trim()) {
      setErrorMsg('Cover letter content cannot be empty.');
      return;
    }
    try {
      setSavingCl(true);
      setErrorMsg('');
      await api.saveCoverLetter(job.id, clContent, clSubject);
      showToast('Cover letter saved!');
      await loadJob(job.id, activeVer);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save cover letter');
    } finally {
      setSavingCl(false);
    }
  };

  const handleMarkJobDone = async () => {
    if (!job) return;
    try {
      await api.updateJob(job.id, { status: 'applied' });
      showToast('Marked as Applied (Done)!');
      await loadJob(job.id, activeVer);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to mark as done');
    }
  };

  const handleCompileNewVersion = async () => {
    if (!job) return;
    if (!tex.trim()) {
      setErrorMsg('LaTeX source cannot be empty.');
      return;
    }
    try {
      setCompiling(true);
      setErrorMsg('');
      const created = await api.saveTailoredResume(job.id, tex, summary, false);
      await loadJob(job.id, created.version);
      setPdfNonce(Date.now());
      showToast(`Saved & compiled v${created.version} (1-page PDF)!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Compilation failed');
    } finally {
      setCompiling(false);
    }
  };

  const leftObj = versions.find((v) => v.version === leftVer) || null;
  const rightObj = versions.find((v) => v.version === rightVer) || null;

  const diffLines = useMemo(() => {
    if (!leftObj || !rightObj) return [];
    return computeLineDiff(leftObj.tex_content, rightObj.tex_content);
  }, [leftObj, rightObj]);

  const charDeltaPct = useMemo(() => {
    if (!v0Obj || !currentVersionObj || v0Obj.visible_chars === 0) return null;
    const pct =
      ((currentVersionObj.visible_chars - v0Obj.visible_chars) / v0Obj.visible_chars) * 100;
    return Math.round(pct * 10) / 10;
  }, [v0Obj, currentVersionObj]);

  return (
    <div className="min-h-screen bg-muted/40 text-foreground flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-border bg-white sticky top-0 z-30 shadow-2xs">
        <div className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-white text-xs font-medium text-foreground hover:bg-secondary"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Jobs
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm font-bold text-foreground truncate">
                  {job ? `${job.title} — ${job.company}` : `Job #${router.query.id || ''}`}
                </h1>
                {currentVersionObj && (
                  <Badge variant={currentVersionObj.page_count <= 1 ? 'success' : 'destructive'}>
                    <CheckCircle2 className="w-3 h-3" /> {currentVersionObj.page_count} Page
                  </Badge>
                )}
                {v0Obj && currentVersionObj && charDeltaPct !== null && currentVersionObj.version > 0 && (
                  <Badge variant="secondary">
                    Length vs v0: {charDeltaPct > 0 ? `+${charDeltaPct}%` : `${charDeltaPct}%`} ·
                    Bullets: {currentVersionObj.bullet_count}/{v0Obj.bullet_count}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <TabsList>
              <TabsTrigger active={viewMode === 'editor'} onClick={() => setViewMode('editor')}>
                <FileCode2 className="w-3.5 h-3.5" /> Editor + PDF
              </TabsTrigger>
              <TabsTrigger
                active={viewMode === 'diff'}
                onClick={() => setViewMode('diff')}
                disabled={versions.length < 2}
              >
                <GitCompare className="w-3.5 h-3.5" /> Compare Text
              </TabsTrigger>
              <TabsTrigger
                active={viewMode === 'compare_pdf'}
                onClick={() => setViewMode('compare_pdf')}
                disabled={versions.length < 2}
              >
                <Columns2 className="w-3.5 h-3.5" /> Compare PDFs
              </TabsTrigger>
              <TabsTrigger active={viewMode === 'match'} onClick={() => setViewMode('match')}>
                <Target className="w-3.5 h-3.5" /> Match &amp; Call Score
                {currentVersionObj?.match && (
                  <span className="ml-1 px-1.5 py-0 rounded bg-white/20 text-[10px]">
                    {currentVersionObj.match.match_percentage}%
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger
                active={viewMode === 'cover_letter'}
                onClick={() => setViewMode('cover_letter')}
              >
                <FileText className="w-3.5 h-3.5" /> Cover Letter
              </TabsTrigger>
            </TabsList>

            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(tex);
                showToast('Copied LaTeX source!');
              }}
            >
              <Copy className="w-3.5 h-3.5" /> Copy .tex
            </Button>
            {job && currentVersionObj && (
              <a
                href={`/api/jobs/${job.id}/resume?version=${currentVersionObj.version}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-secondary text-secondary-foreground text-xs font-medium hover:bg-accent"
              >
                <Download className="w-3.5 h-3.5" /> Download v{currentVersionObj.version} PDF
              </a>
            )}
            <Button size="sm" onClick={handleCompileNewVersion} disabled={compiling || loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${compiling ? 'animate-spin' : ''}`} />
              {compiling ? 'Compiling...' : 'Save as New Version (1-Page PDF)'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openQueueModal(activeVer)}
              disabled={loading || !job}
            >
              <Mail className="w-3.5 h-3.5" />
              Queue Email (v{activeVer})
            </Button>
          </div>
        </div>

        {/* Version History Strip */}
        {versions.length > 0 && (
          <div className="w-full px-4 py-2 border-t border-border bg-secondary/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="flex items-center gap-1 text-xs font-semibold text-primary">
                <History className="w-3.5 h-3.5" /> Versions:
              </span>
              {versions.map((v) => (
                <button
                  key={v.version}
                  type="button"
                  onClick={() => handleSwitchVersion(v.version)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-all ${
                    activeVer === v.version
                      ? 'bg-primary text-primary-foreground border-primary shadow-2xs'
                      : 'bg-white text-foreground border-border hover:border-primary/50'
                  }`}
                >
                  <span>
                    v{v.version} ({v.created_by === 'original' ? 'Original' : v.created_by})
                  </span>
                  {v.match && (
                    <span
                      className={`px-1.5 py-0 rounded text-[10px] font-semibold ${
                        activeVer === v.version
                          ? 'bg-white/20 text-white'
                          : 'bg-secondary text-primary'
                      }`}
                    >
                      {v.match.match_percentage}%
                    </span>
                  )}
                  {v.is_selected === 1 && (
                    <span
                      className={`px-1.5 py-0 rounded text-[10px] font-bold ${
                        activeVer === v.version
                          ? 'bg-white text-primary'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      Email Active
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {currentVersionObj && currentVersionObj.is_selected !== 1 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleSelectForEmail(currentVersionObj.version)}
                >
                  Use v{currentVersionObj.version} for Email
                </Button>
              )}
              {currentVersionObj && currentVersionObj.version > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDeleteVersion(currentVersionObj.version)}
                  className="border-red-200 text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete v{currentVersionObj.version}
                </Button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full p-4 space-y-3">
        {errorMsg && (
          <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {currentVersionObj && currentVersionObj.warnings && currentVersionObj.warnings.length > 0 && (
          <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 space-y-1">
            {currentVersionObj.warnings.map((w, i) => (
              <div key={i} className="flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Mode 1: Editor + PDF */}
        {viewMode === 'editor' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-[calc(100vh-170px)] min-h-[540px]">
            <Card className="p-4 flex flex-col gap-3 h-full min-h-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                  <FileCode2 className="w-4 h-4" />
                  LaTeX Editor — v{activeVer}{' '}
                  {activeVer === 0 ? '(v0 Original — saving creates v' + versions.length + ')' : ''}
                </div>
                {currentVersionObj && (
                  <span className="text-[11px] text-muted-foreground">
                    {currentVersionObj.visible_chars} chars · {currentVersionObj.bullet_count}{' '}
                    bullets
                  </span>
                )}
              </div>

              <Input
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Notes for this version (e.g. Added Kubernetes keyword)..."
                className="text-xs shrink-0"
              />

              <textarea
                value={tex}
                onChange={(e) => setTex(e.target.value)}
                spellCheck={false}
                placeholder="Load your master .tex or let ChatGPT sync a tailored resume for this job..."
                className="flex-1 min-h-0 w-full rounded-lg border border-input bg-white px-3 py-2.5 font-mono text-xs text-foreground leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none overflow-y-auto"
              />

              <div className="flex items-center justify-between gap-2 shrink-0 pt-1">
                <span className="text-[11px] text-muted-foreground">
                  Edit the LaTeX above, then compile to update the PDF preview.
                </span>
                <Button size="sm" onClick={handleCompileNewVersion} disabled={compiling || loading}>
                  <RefreshCw className={`w-3.5 h-3.5 ${compiling ? 'animate-spin' : ''}`} />
                  {compiling ? 'Compiling...' : 'Save & Compile 1-Page PDF'}
                </Button>
              </div>
            </Card>

            <Card className="p-4 flex flex-col gap-3 h-full min-h-0">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  PDF Preview — v{activeVer}
                </span>
                {job && currentVersionObj && (
                  <button
                    type="button"
                    onClick={() => setPdfNonce(Date.now())}
                    className="text-xs text-primary hover:underline cursor-pointer"
                  >
                    Refresh Preview
                  </button>
                )}
              </div>

              {job && currentVersionObj ? (
                <iframe
                  key={`${activeVer}-${pdfNonce}`}
                  src={`/api/jobs/${job.id}/resume?version=${activeVer}&inline=1&t=${pdfNonce}`}
                  className="w-full flex-1 rounded-lg border border-border bg-white"
                  title="Tailored Resume PDF Preview"
                />
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center border border-dashed border-border rounded-xl bg-muted/30 text-center p-8">
                  <FileCode2 className="w-10 h-10 text-primary/40 mb-2" />
                  <p className="text-sm font-semibold text-foreground">No resume versions yet</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                    Upload your Overleaf <code>.tex</code> file in the Resume tab, then refresh
                    this page.
                  </p>
                </div>
              )}
            </Card>
          </div>
        )}

        {/* Mode 2: Compare Text (Diff) */}
        {viewMode === 'diff' && (
          <Card className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div className="flex items-center gap-3 flex-wrap text-xs">
                <span className="font-semibold text-foreground">Compare:</span>
                <select
                  value={leftVer}
                  onChange={(e) => setLeftVer(Number(e.target.value))}
                  className="h-8 bg-white border border-input rounded-lg px-2.5 text-xs"
                >
                  {versions.map((v) => (
                    <option key={v.version} value={v.version}>
                      v{v.version} ({v.created_by})
                    </option>
                  ))}
                </select>
                <span className="text-muted-foreground">vs</span>
                <select
                  value={rightVer}
                  onChange={(e) => setRightVer(Number(e.target.value))}
                  className="h-8 bg-white border border-input rounded-lg px-2.5 text-xs"
                >
                  {versions.map((v) => (
                    <option key={v.version} value={v.version}>
                      v{v.version} ({v.created_by})
                    </option>
                  ))}
                </select>
              </div>

              {leftObj && rightObj && (
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant="outline">
                    Chars: {leftObj.visible_chars} &rarr; {rightObj.visible_chars} (
                    {rightObj.visible_chars - leftObj.visible_chars >= 0 ? '+' : ''}
                    {rightObj.visible_chars - leftObj.visible_chars})
                  </Badge>
                  <Badge variant="outline">
                    Bullets: {leftObj.bullet_count} &rarr; {rightObj.bullet_count}
                  </Badge>
                </div>
              )}
            </div>

            {rightObj && rightObj.patches && rightObj.patches.length > 0 && (
              <div className="bg-secondary/60 border border-border rounded-xl p-3 space-y-1.5">
                <p className="text-xs font-semibold text-primary">AI Tailoring Reasons (v{rightObj.version}):</p>
                <ul className="list-disc pl-4 space-y-1 text-xs text-foreground">
                  {rightObj.patches.map((p, idx) => (
                    <li key={idx}>
                      {p.reason || 'Targeted keyword/phrase update'}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="border border-border rounded-xl overflow-hidden bg-white font-mono text-xs max-h-[calc(100vh-300px)] overflow-y-auto">
              {diffLines.map((line, idx) => (
                <div
                  key={idx}
                  className={`px-3 py-0.5 whitespace-pre-wrap border-b border-border/40 ${
                    line.type === 'added'
                      ? 'bg-emerald-50 text-emerald-900'
                      : line.type === 'removed'
                      ? 'bg-red-50 text-red-900'
                      : 'text-foreground/80'
                  }`}
                >
                  <span className="inline-block w-5 select-none opacity-60">
                    {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                  </span>
                  {line.text}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Mode 3: Compare PDFs Side-by-Side */}
        {viewMode === 'compare_pdf' && job && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-[calc(100vh-165px)]">
            <Card className="p-4 flex flex-col gap-3 h-full">
              <div className="flex items-center justify-between">
                <select
                  value={leftVer}
                  onChange={(e) => setLeftVer(Number(e.target.value))}
                  className="h-8 bg-white border border-input rounded-lg px-2.5 text-xs font-semibold"
                >
                  {versions.map((v) => (
                    <option key={v.version} value={v.version}>
                      v{v.version} ({v.created_by})
                    </option>
                  ))}
                </select>
                {leftObj && (
                  <Badge variant="outline">
                    {leftObj.page_count}p · {leftObj.visible_chars} chars
                  </Badge>
                )}
              </div>
              <iframe
                key={`left-${leftVer}-${pdfNonce}`}
                src={`/api/jobs/${job.id}/resume?version=${leftVer}&inline=1&t=${pdfNonce}`}
                className="w-full flex-1 rounded-lg border border-border bg-white"
                title="Left Resume Version PDF"
              />
            </Card>

            <Card className="p-4 flex flex-col gap-3 h-full">
              <div className="flex items-center justify-between">
                <select
                  value={rightVer}
                  onChange={(e) => setRightVer(Number(e.target.value))}
                  className="h-8 bg-white border border-input rounded-lg px-2.5 text-xs font-semibold"
                >
                  {versions.map((v) => (
                    <option key={v.version} value={v.version}>
                      v{v.version} ({v.created_by})
                    </option>
                  ))}
                </select>
                {rightObj && (
                  <Badge variant="outline">
                    {rightObj.page_count}p · {rightObj.visible_chars} chars
                  </Badge>
                )}
              </div>
              <iframe
                key={`right-${rightVer}-${pdfNonce}`}
                src={`/api/jobs/${job.id}/resume?version=${rightVer}&inline=1&t=${pdfNonce}`}
                className="w-full flex-1 rounded-lg border border-border bg-white"
                title="Right Resume Version PDF"
              />
            </Card>
          </div>
        )}

        {/* Mode 4: Match & Call Score per Version (Synced by ChatGPT MCP) */}
        {viewMode === 'match' && (
          <div className="space-y-4">
            {/* Score Comparison Across Versions */}
            {versions.length > 0 && (
              <Card className="p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-primary mb-3">
                  Match &amp; Call Score Across Resume Versions (Synced by ChatGPT)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {versions.map((v) => (
                    <button
                      key={v.version}
                      type="button"
                      onClick={() => handleSwitchVersion(v.version)}
                      className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        activeVer === v.version
                          ? 'bg-white border-primary ring-2 ring-primary/15'
                          : 'bg-muted/30 border-border hover:border-primary/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-foreground">
                          v{v.version} ({v.created_by})
                        </span>
                        {v.is_selected === 1 && <Badge variant="success">Email Active</Badge>}
                      </div>
                      {v.match ? (
                        <div className="flex items-center gap-3 mt-2 text-xs">
                          <span className={`font-bold ${scoreColor(v.match.match_percentage)}`}>
                            Match: {v.match.match_percentage}%
                          </span>
                          <span className={`font-bold ${scoreColor(v.match.call_probability)}`}>
                            Call: {v.match.call_probability}%
                          </span>
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground mt-2">Not analyzed yet</p>
                      )}
                    </button>
                  ))}
                </div>
              </Card>
            )}

            {/* Selected Version Analysis */}
            <Card className="p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h3 className="text-sm font-bold text-foreground">
                  Analysis for v{activeVer}{' '}
                  {currentVersionObj?.created_by === 'original' ? '(Original)' : ''}
                </h3>
                {currentVersionObj?.match?.synced_at && (
                  <span className="text-xs text-muted-foreground">
                    Synced: {currentVersionObj.match.synced_at}
                  </span>
                )}
              </div>

              {!currentVersionObj?.match ? (
                <div className="p-8 text-center bg-muted/40 border border-dashed border-border rounded-xl">
                  <Target className="w-8 h-8 text-primary/50 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-foreground">
                    No ChatGPT match analysis synced for v{activeVer} yet
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-lg mx-auto">
                    Ask ChatGPT: &ldquo;Analyze Job #{job?.id} against resume v{activeVer} (from
                    get_job), identify gaps, give match percentage &amp; call probability, and sync
                    it with sync_job_match (version: {activeVer}).&rdquo;
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-secondary/50 border border-border rounded-xl p-4">
                      <p className="text-xs text-muted-foreground">Match Percentage</p>
                      <p
                        className={`text-2xl font-bold mt-1 ${scoreColor(
                          currentVersionObj.match.match_percentage
                        )}`}
                      >
                        {currentVersionObj.match.match_percentage}%
                      </p>
                    </div>
                    <div className="bg-secondary/50 border border-border rounded-xl p-4">
                      <p className="text-xs text-muted-foreground">Call Probability</p>
                      <p
                        className={`text-2xl font-bold mt-1 ${scoreColor(
                          currentVersionObj.match.call_probability
                        )}`}
                      >
                        {currentVersionObj.match.call_probability}%
                      </p>
                    </div>
                    <div className="bg-secondary/50 border border-border rounded-xl p-4">
                      <p className="text-xs text-muted-foreground">Will Get Call?</p>
                      <p className="text-lg font-bold text-foreground mt-1.5 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-primary" />
                        {currentVersionObj.match.will_get_call}
                      </p>
                    </div>
                  </div>

                  <div className="bg-white border border-border rounded-xl p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                      Analysis Summary
                    </h4>
                    <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                      {currentVersionObj.match.summary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-red-50/70 border border-red-200 rounded-xl p-4">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-primary mb-2">
                        <AlertTriangle className="w-3.5 h-3.5" /> Identified Gaps
                      </h4>
                      {currentVersionObj.match.gaps.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No major gaps reported.</p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-foreground list-disc pl-4">
                          {currentVersionObj.match.gaps.map((g, i) => (
                            <li key={i}>{g}</li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 mb-2">
                        <Lightbulb className="w-3.5 h-3.5" /> Suggestions
                      </h4>
                      {currentVersionObj.match.suggestions.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No suggestions listed.</p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-foreground list-disc pl-4">
                          {currentVersionObj.match.suggestions.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </>
              )}
            </Card>
          </div>
        )}

        {/* Mode 5: Cover Letter Editor */}
        {viewMode === 'cover_letter' && (
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">Cover Letter</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {job?.cover_letter
                    ? `Version ${job.cover_letter.version} · Last updated by ${job.cover_letter.updated_by}`
                    : 'No cover letter synced yet — write one here or ask ChatGPT to sync_cover_letter.'}
                </p>
              </div>
              {versions.length > 0 && (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    Resume Version:
                  </label>
                  <select
                    value={activeVer}
                    onChange={(e) => handleSwitchVersion(Number(e.target.value))}
                    className="h-8 bg-white border border-input rounded-lg px-2.5 text-xs text-foreground"
                  >
                    {versions.map((v) => (
                      <option key={v.version} value={v.version}>
                        v{v.version} ({v.created_by === 'original' ? 'Original' : v.created_by})
                        {v.match ? ` · ${v.match.match_percentage}%` : ''}
                        {v.is_selected === 1 ? ' [Email Active]' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Email Subject Suggestion
              </label>
              <Input
                type="text"
                value={clSubject}
                onChange={(e) => setClSubject(e.target.value)}
                placeholder={job ? `Application for ${job.title}` : 'Application subject'}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Cover Letter Content (Editable)
              </label>
              <Textarea
                rows={16}
                value={clContent}
                onChange={(e) => setClContent(e.target.value)}
                placeholder="Ask ChatGPT to create a cover letter for this job and sync it, or write/edit it directly here..."
                className="leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={handleSaveCoverLetter} disabled={savingCl}>
                {savingCl ? 'Saving...' : 'Save Cover Letter'}
              </Button>
              <Button variant="secondary" onClick={() => openQueueModal(activeVer)}>
                <Mail className="w-4 h-4" />
                Queue Email (v{activeVer} + Cover Letter)
              </Button>
              {job && currentVersionObj && (
                <a
                  href={`/api/jobs/${job.id}/resume?version=${activeVer}`}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-border bg-white text-sm font-medium text-foreground hover:bg-secondary"
                >
                  <Download className="w-4 h-4 text-primary" />
                  Download Resume (v{activeVer})
                </a>
              )}
              <a
                href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                  job?.hr_email || ''
                )}&su=${encodeURIComponent(clSubject)}&body=${encodeURIComponent(clContent)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-primary/40 bg-secondary text-sm font-medium text-primary hover:bg-accent"
              >
                <ExternalLink className="w-4 h-4" />
                Open in Gmail
              </a>
              <Button
                type="button"
                variant="outline"
                onClick={handleMarkJobDone}
                disabled={job?.status === 'applied'}
                className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {job?.status === 'applied' ? 'Applied (Done)' : 'Done'}
              </Button>
            </div>
          </Card>
        )}
      </main>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl border border-primary/30 bg-white text-primary shadow-lg text-sm font-medium">
          {toast}
        </div>
      )}

      <Dialog open={showQueueModal} onOpenChange={setShowQueueModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Queue / Schedule Application Email</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleQueueEmail} className="space-y-3">
            {job?.discovered_emails && job.discovered_emails.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {job.discovered_emails.map((item) => (
                  <button
                    key={item.email}
                    type="button"
                    onClick={() => setQueueForm({ ...queueForm, to_email: item.email })}
                    className={`px-2 py-0.5 rounded-md border text-[11px] cursor-pointer ${
                      queueForm.to_email === item.email
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-secondary text-foreground border-border'
                    }`}
                  >
                    {item.email}
                  </button>
                ))}
              </div>
            )}

            <Input
              required
              type="email"
              placeholder="Recipient Email (e.g. hr@company.com)"
              value={queueForm.to_email}
              onChange={(e) => setQueueForm({ ...queueForm, to_email: e.target.value })}
            />
            <Input
              required
              placeholder="Subject"
              value={queueForm.subject}
              onChange={(e) => setQueueForm({ ...queueForm, subject: e.target.value })}
            />
            <Textarea
              required
              rows={7}
              placeholder="Email body..."
              value={queueForm.body}
              onChange={(e) => setQueueForm({ ...queueForm, body: e.target.value })}
            />

            {versions.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Resume Version to Attach
                </label>
                <select
                  value={queueForm.resume_version}
                  onChange={(e) =>
                    setQueueForm({ ...queueForm, resume_version: Number(e.target.value) })
                  }
                  className="h-9 w-full bg-white border border-input rounded-lg px-3 text-xs text-foreground"
                >
                  {versions.map((v) => (
                    <option key={v.version} value={v.version}>
                      v{v.version} ({v.created_by}) — {v.page_count}p
                      {v.match ? ` · Match ${v.match.match_percentage}%` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-6 text-xs text-foreground">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={queueForm.attach_resume}
                  onChange={(e) =>
                    setQueueForm({ ...queueForm, attach_resume: e.target.checked })
                  }
                />
                Attach Resume (v{queueForm.resume_version} PDF)
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={queueForm.attach_cover_letter}
                  onChange={(e) =>
                    setQueueForm({ ...queueForm, attach_cover_letter: e.target.checked })
                  }
                />
                Attach Cover Letter (PDF)
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Schedule Send via Gmail SMTP (optional — leave empty to queue)
              </label>
              <Input
                type="datetime-local"
                value={queueForm.scheduled_at}
                onChange={(e) => setQueueForm({ ...queueForm, scheduled_at: e.target.value })}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setShowQueueModal(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={queueing}>
                {queueing
                  ? 'Saving...'
                  : queueForm.scheduled_at
                  ? 'Schedule Email'
                  : 'Add to Email Queue'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
