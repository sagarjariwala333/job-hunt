import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Mail,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { JobDetail, JobSummary } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface JobsViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onEmailQueued: () => void;
}

const STATUS_BADGE_VARIANT: Record<
  string,
  'default' | 'secondary' | 'outline' | 'success' | 'warning'
> = {
  saved: 'outline',
  analyzed: 'secondary',
  cover_letter_ready: 'default',
  queued: 'warning',
  applied: 'success',
  archived: 'outline',
};

function scoreColor(score: number): string {
  if (score >= 75) return 'text-emerald-700';
  if (score >= 50) return 'text-amber-700';
  return 'text-primary';
}

export const JobsView: React.FC<JobsViewProps> = ({ onNotify, onEmailQueued }) => {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<
    'overview' | 'resume' | 'emails_found'
  >('overview');
  const [loading, setLoading] = useState(true);

  const [clSubject, setClSubject] = useState('');
  const [clContent, setClContent] = useState('');
  const [savingCl, setSavingCl] = useState(false);

  const [tailoredTex, setTailoredTex] = useState('');
  const [tailoredSummary, setTailoredSummary] = useState('');
  const [savingTex, setSavingTex] = useState(false);
  const [texError, setTexError] = useState('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [newJob, setNewJob] = useState({
    title: '',
    company: '',
    location: '',
    salary: '',
    apply_url: '',
    chatgpt_summary: '',
    description: '',
  });

  const [showQueueModal, setShowQueueModal] = useState(false);
  const [queueForm, setQueueForm] = useState({
    to_email: '',
    subject: '',
    body: '',
    attach_resume: true,
    attach_cover_letter: true,
    scheduled_at: '',
  });

  const loadJobs = async () => {
    try {
      setLoading(true);
      const data = await api.listJobs(statusFilter, search);
      setJobs(data);
      if (data.length > 0 && (!selectedId || !data.some((j) => j.id === selectedId))) {
        setSelectedId(data[0].id);
      } else if (data.length === 0) {
        setSelectedId(null);
        setDetail(null);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load jobs', 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (id: number) => {
    try {
      const d = await api.getJob(id);
      setDetail(d);
      setClSubject(d.cover_letter?.subject_suggestion || `Application for ${d.title} - ${d.company}`);
      setClContent(d.cover_letter?.content || '');
      setTailoredTex(d.tailored_resume?.tex_content || '');
      setTailoredSummary(d.tailored_resume?.change_summary || '');
      setTexError('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load job details', 'error');
    }
  };

  useEffect(() => {
    loadJobs();
  }, [statusFilter]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    }
  }, [selectedId]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadJobs();
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!detail) return;
    try {
      await api.updateJob(detail.id, { status: newStatus });
      onNotify(`Updated status to "${newStatus}"`);
      await loadDetail(detail.id);
      await loadJobs();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status', 'error');
    }
  };

  const handleDeleteJob = async () => {
    if (!detail) return;
    if (!confirm(`Delete "${detail.title}" at ${detail.company}?`)) return;
    try {
      await api.deleteJob(detail.id);
      onNotify('Job deleted');
      setSelectedId(null);
      setDetail(null);
      await loadJobs();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete job', 'error');
    }
  };

  const handleSaveCoverLetter = async () => {
    if (!detail) return;
    if (!clContent.trim()) {
      onNotify('Cover letter content cannot be empty', 'error');
      return;
    }
    try {
      setSavingCl(true);
      await api.saveCoverLetter(detail.id, clContent, clSubject);
      onNotify('Cover letter saved!');
      await loadDetail(detail.id);
      await loadJobs();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save cover letter', 'error');
    } finally {
      setSavingCl(false);
    }
  };

  const handleSaveTailoredResume = async () => {
    if (!detail) return;
    if (!tailoredTex.trim()) {
      onNotify('LaTeX source cannot be empty', 'error');
      return;
    }
    try {
      setSavingTex(true);
      setTexError('');
      await api.saveTailoredResume(detail.id, tailoredTex, tailoredSummary);
      onNotify('Compiled 1-page personalized resume PDF!');
      await loadDetail(detail.id);
      await loadJobs();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to compile tailored resume';
      setTexError(msg);
      onNotify(msg, 'error');
    } finally {
      setSavingTex(false);
    }
  };

  const handleLoadMasterTex = async () => {
    try {
      const resumes = await api.listResumes();
      const active = resumes.find((r) => r.is_active === 1) || resumes[0];
      if (!active?.tex_content) {
        onNotify('No .tex master resume found. Upload your Overleaf .tex in the Resume tab.', 'error');
        return;
      }
      setTailoredTex(active.tex_content);
      setTexError('');
      onNotify(`Loaded master LaTeX from "${active.filename}"`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load master .tex', 'error');
    }
  };

  const openQueueEmailModal = (overrideEmail?: string) => {
    if (!detail) return;
    setQueueForm({
      to_email: overrideEmail ?? detail.hr_email ?? '',
      subject:
        clSubject ||
        detail.cover_letter?.subject_suggestion ||
        `Application for ${detail.title} at ${detail.company}`,
      body: clContent || detail.cover_letter?.content || '',
      attach_resume: true,
      attach_cover_letter: Boolean(clContent || detail.cover_letter?.content),
      scheduled_at: '',
    });
    setShowQueueModal(true);
  };

  const handleSelectDiscoveredEmail = async (email: string) => {
    if (!detail) return;
    try {
      await api.updateJob(detail.id, { hr_email: email });
      onNotify(`Selected ${email} for queueing`);
      await loadDetail(detail.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update email', 'error');
    }
  };

  const handleQueueEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api.queueEmail({
        job_id: detail.id,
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
      onNotify(
        queueForm.scheduled_at
          ? `Email scheduled for ${new Date(queueForm.scheduled_at).toLocaleString()}!`
          : 'Email queued! Review or send it from the Email Queue tab.'
      );
      onEmailQueued();
      await loadDetail(detail.id);
      await loadJobs();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to queue email', 'error');
    }
  };

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.createJob(newJob);
      setShowAddModal(false);
      setNewJob({
        title: '',
        company: '',
        location: '',
        salary: '',
        apply_url: '',
        chatgpt_summary: '',
        description: '',
      });
      onNotify('Job added!');
      await loadJobs();
      setSelectedId(created.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add job', 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full">
      {/* Left Column: Job List */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <form onSubmit={handleSearchSubmit} className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search jobs, companies..."
              className="pl-9"
            />
          </form>
          <Button onClick={() => setShowAddModal(true)} className="shrink-0">
            <Plus className="w-4 h-4" />
            Add Job
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'all', label: 'All' },
            { key: 'no_resume', label: 'Not in Resume Phase' },
            { key: 'resume_stage', label: 'In Resume Stage' },
            { key: 'queued', label: 'Queued / Scheduled' },
            { key: 'applied', label: 'Applied' },
          ].map((f) => (
            <Button
              key={f.key}
              size="sm"
              variant={statusFilter === f.key ? 'default' : 'outline'}
              onClick={() => setStatusFilter(f.key)}
              className="h-7 px-2.5 text-xs"
            >
              {f.label}
            </Button>
          ))}
        </div>

        <div className="space-y-2.5 overflow-y-auto max-h-[calc(100vh-250px)] pr-1">
          {loading ? (
            <Card className="p-6 text-center text-sm text-muted-foreground">Loading jobs...</Card>
          ) : jobs.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <Briefcase className="w-8 h-8 text-primary/60 mx-auto mb-2" />
              <p className="text-sm font-semibold text-foreground">No stored jobs yet</p>
              <p className="text-xs text-muted-foreground mt-1">
                Search for jobs in ChatGPT and say &ldquo;store these jobs&rdquo;, or click Add Job.
              </p>
            </Card>
          ) : (
            jobs.map((job) => (
              <button
                key={job.id}
                onClick={() => setSelectedId(job.id)}
                className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
                  selectedId === job.id
                    ? 'bg-white border-primary ring-2 ring-primary/15 shadow-sm'
                    : 'bg-white border-border hover:border-primary/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-muted-foreground">#{job.id}</span>
                      <h3 className="font-semibold text-foreground text-sm line-clamp-1">
                        {job.title}
                      </h3>
                    </div>
                    <p className="text-xs text-primary font-medium mt-0.5">{job.company}</p>
                  </div>
                  <Badge variant={STATUS_BADGE_VARIANT[job.status] || 'outline'}>
                    {job.status.replaceAll('_', ' ')}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-3 mt-3 text-xs">
                  {job.location && (
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <MapPin className="w-3 h-3" /> {job.location}
                    </span>
                  )}
                  {job.match_percentage !== null && (
                    <span className={`font-semibold ${scoreColor(job.match_percentage)}`}>
                      Match: {job.match_percentage}%
                    </span>
                  )}
                  {job.call_probability !== null && (
                    <span className={`font-semibold ${scoreColor(job.call_probability)}`}>
                      Call Prob: {job.call_probability}%
                    </span>
                  )}
                  {Boolean(job.has_cover_letter) && (
                    <span className="flex items-center gap-1 text-primary font-medium">
                      <FileText className="w-3 h-3" /> Cover Letter
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right Column: Job Detail */}
      <Card className="lg:col-span-7 p-6 overflow-y-auto max-h-[calc(100vh-140px)]">
        {!detail ? (
          <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-20">
            <Briefcase className="w-10 h-10 mb-3 text-primary/40" />
            <p className="text-sm">Select a job to view JD, match score, and cover letter.</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="font-mono">
                    Job #{detail.id}
                  </Badge>
                  <span className="text-xs text-muted-foreground">via {detail.source}</span>
                </div>
                <h2 className="text-xl font-bold text-foreground mt-1.5">{detail.title}</h2>
                <p className="text-sm text-primary font-semibold">{detail.company}</p>
                <div className="flex flex-wrap gap-3 mt-2 text-xs text-muted-foreground">
                  {detail.location && <span>Location: {detail.location}</span>}
                  {detail.salary && <span>Salary: {detail.salary}</span>}
                  {detail.job_type && <span>Type: {detail.job_type}</span>}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={detail.status}
                  onChange={(e) => handleStatusChange(e.target.value)}
                  className="h-8 bg-white border border-input rounded-lg px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="saved">saved</option>
                  <option value="analyzed">analyzed</option>
                  <option value="cover_letter_ready">cover letter ready</option>
                  <option value="queued">queued</option>
                  <option value="applied">applied</option>
                  <option value="archived">archived</option>
                </select>
                <Button size="sm" onClick={() => openQueueEmailModal()}>
                  <Mail className="w-3.5 h-3.5" />
                  Queue Email
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={handleDeleteJob}
                  title="Delete Job"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>

            <TabsList>
              <TabsTrigger active={activeTab === 'overview'} onClick={() => setActiveTab('overview')}>
                JD &amp; Links
              </TabsTrigger>
              <TabsTrigger active={activeTab === 'resume'} onClick={() => setActiveTab('resume')}>
                <FileCode2 className="w-3.5 h-3.5" />
                Tailored Resume
                {detail.tailored_resume && (
                  <span className="ml-1 px-1.5 py-0.2 bg-white/20 rounded text-[10px]">
                    1p
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger
                active={activeTab === 'emails_found'}
                onClick={() => setActiveTab('emails_found')}
              >
                <Mail className="w-3.5 h-3.5" />
                Emails Found
                {((detail.discovered_emails?.length || 0) > 0 || detail.hr_email) && (
                  <span className="ml-1 px-1.5 py-0.2 bg-white/20 rounded text-[10px]">
                    {detail.discovered_emails?.length || (detail.hr_email ? 1 : 0)}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            {activeTab === 'overview' && (
              <div className="space-y-4">
                {(detail.apply_url || detail.links.length > 0) && (
                  <div className="bg-secondary/60 border border-border rounded-xl p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-primary mb-2">
                      Necessary Links
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {detail.apply_url && (
                        <a
                          href={detail.apply_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-[#66001a]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Apply Link
                        </a>
                      )}
                      {detail.links.map((lnk, idx) => (
                        <a
                          key={idx}
                          href={lnk.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-border text-foreground text-xs font-medium hover:bg-secondary"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-primary" /> {lnk.label}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {detail.chatgpt_summary && (
                  <div className="bg-secondary border border-primary/20 rounded-xl p-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-primary mb-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> ChatGPT Summary
                    </div>
                    <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                      {detail.chatgpt_summary}
                    </p>
                  </div>
                )}

                <div className="bg-muted/50 border border-border rounded-xl p-4">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                    Job Description
                  </h4>
                  <div className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                    {detail.description}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'resume' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-muted-foreground">
                    {detail.tailored_resume ? (
                      <span className="flex items-center gap-2">
                        <Badge variant="success">
                          <CheckCircle2 className="w-3 h-3" /> {detail.tailored_resume.page_count} Page Verified
                        </Badge>
                        <span>
                          v{detail.tailored_resume.version} · Updated by{' '}
                          {detail.tailored_resume.updated_by}
                        </span>
                      </span>
                    ) : (
                      'No personalized resume yet — ask ChatGPT to tailor your .tex resume or load your master .tex below.'
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/jobs/${detail.id}/resume`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-[#66001a]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open Side-by-Side Editor &amp; PDF
                    </Link>
                    <Button size="sm" variant="outline" onClick={handleLoadMasterTex}>
                      Load Master .tex
                    </Button>
                    {detail.tailored_resume && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            navigator.clipboard.writeText(tailoredTex);
                            onNotify('Copied LaTeX source!');
                          }}
                        >
                          <Copy className="w-3.5 h-3.5" /> Copy .tex
                        </Button>
                        <a
                          href={`/api/jobs/${detail.id}/resume`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-secondary text-secondary-foreground text-xs font-medium hover:bg-accent"
                        >
                          <Download className="w-3.5 h-3.5" /> Download PDF
                        </a>
                      </>
                    )}
                  </div>
                </div>

                {texError && (
                  <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{texError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Tailoring Notes / Change Summary
                  </label>
                  <Input
                    value={tailoredSummary}
                    onChange={(e) => setTailoredSummary(e.target.value)}
                    placeholder="e.g. Emphasized Node.js & SQLite bullets, added Kubernetes keyword"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Personalized LaTeX (.tex) — Strictly Enforced 1-Page Limit
                  </label>
                  <Textarea
                    rows={15}
                    value={tailoredTex}
                    onChange={(e) => setTailoredTex(e.target.value)}
                    placeholder="Paste or load your Overleaf .tex here, or ask ChatGPT to sync_tailored_resume for this job..."
                    className="font-mono text-xs leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button onClick={handleSaveTailoredResume} disabled={savingTex}>
                    {savingTex ? 'Compiling & Checking Page Count...' : 'Save & Compile 1-Page PDF'}
                  </Button>
                  <Button variant="secondary" onClick={() => openQueueEmailModal()}>
                    <Mail className="w-4 h-4" />
                    Queue Email (Attaches Tailored PDF)
                  </Button>
                </div>
              </div>
            )}

            {activeTab === 'emails_found' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-secondary/50 border border-border rounded-xl p-4">
                  <div>
                    <p className="text-xs font-semibold text-foreground">
                      Primary Recipient Email
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Used automatically when you click Queue Email for this job.
                    </p>
                  </div>
                  {detail.hr_email ? (
                    <Badge variant="success">{detail.hr_email}</Badge>
                  ) : (
                    <Badge variant="outline">None selected</Badge>
                  )}
                </div>

                {(!detail.discovered_emails || detail.discovered_emails.length === 0) &&
                !detail.hr_email ? (
                  <div className="p-8 text-center bg-muted/40 border border-dashed border-border rounded-xl">
                    <Mail className="w-8 h-8 text-primary/50 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-foreground">No emails found yet</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                      Ask ChatGPT: &ldquo;Find the HR or careers email (or fallback contact email)
                      for Job #{detail.id} and save it with find_job_email or update_job.&rdquo;
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {(detail.discovered_emails && detail.discovered_emails.length > 0
                      ? detail.discovered_emails
                      : detail.hr_email
                      ? [{ email: detail.hr_email, category: 'hr_career' as const, source: 'mcp' }]
                      : []
                    ).map((item) => (
                      <div
                        key={item.email}
                        className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                          detail.hr_email === item.email
                            ? 'bg-white border-primary ring-2 ring-primary/15'
                            : 'bg-white border-border'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {item.email}
                            </span>
                            <Badge
                              variant={item.category === 'hr_career' ? 'default' : 'secondary'}
                            >
                              {item.category === 'hr_career' ? 'HR / Careers' : 'Fallback'}
                            </Badge>
                          </div>
                          {item.source && (
                            <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                              Source: {item.source}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {detail.hr_email !== item.email && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleSelectDiscoveredEmail(item.email)}
                            >
                              Set Primary
                            </Button>
                          )}
                          <Button size="sm" onClick={() => openQueueEmailModal(item.email)}>
                            <Mail className="w-3.5 h-3.5" /> Queue Email
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Card>

      <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Job Manually</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateJob} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Input
                required
                placeholder="Job Title *"
                value={newJob.title}
                onChange={(e) => setNewJob({ ...newJob, title: e.target.value })}
              />
              <Input
                required
                placeholder="Company *"
                value={newJob.company}
                onChange={(e) => setNewJob({ ...newJob, company: e.target.value })}
              />
              <Input
                placeholder="Location"
                value={newJob.location}
                onChange={(e) => setNewJob({ ...newJob, location: e.target.value })}
              />
              <Input
                placeholder="Salary"
                value={newJob.salary}
                onChange={(e) => setNewJob({ ...newJob, salary: e.target.value })}
              />
            </div>
            <Input
              placeholder="Apply URL"
              value={newJob.apply_url}
              onChange={(e) => setNewJob({ ...newJob, apply_url: e.target.value })}
            />
            <Textarea
              rows={2}
              placeholder="Summary (optional)"
              value={newJob.chatgpt_summary}
              onChange={(e) => setNewJob({ ...newJob, chatgpt_summary: e.target.value })}
            />
            <Textarea
              required
              rows={5}
              placeholder="Full Job Description *"
              value={newJob.description}
              onChange={(e) => setNewJob({ ...newJob, description: e.target.value })}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setShowAddModal(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Job</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showQueueModal} onOpenChange={setShowQueueModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Queue Application Email</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleQueueEmail} className="space-y-3">
            <Input
              required
              type="email"
              placeholder="Recipient Email (e.g. hiring@company.com)"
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
              rows={8}
              placeholder="Email body..."
              value={queueForm.body}
              onChange={(e) => setQueueForm({ ...queueForm, body: e.target.value })}
            />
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
                Attach Active Resume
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
              <Button type="submit">Add to Email Queue</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
