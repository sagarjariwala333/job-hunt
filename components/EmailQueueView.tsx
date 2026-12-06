import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Mail,
  Paperclip,
  Plus,
  Send,
  Settings,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { QueuedEmail, SmtpSettings } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface EmailQueueViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onQueueChanged: () => void;
}

function toLocalDatetimeInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const EmailQueueView: React.FC<EmailQueueViewProps> = ({ onNotify, onQueueChanged }) => {
  const [emails, setEmails] = useState<QueuedEmail[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({
    to_email: '',
    subject: '',
    body: '',
    attach_resume: true,
    attach_cover_letter: true,
    scheduled_at: '',
  });
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [sendingAll, setSendingAll] = useState(false);

  const [showNewModal, setShowNewModal] = useState(false);
  const [newForm, setNewForm] = useState({
    to_email: '',
    subject: '',
    body: '',
    attach_resume: true,
    attach_cover_letter: true,
    scheduled_at: '',
  });

  const [showSmtpModal, setShowSmtpModal] = useState(false);
  const [smtp, setSmtp] = useState<SmtpSettings>({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    user: '',
    pass: '',
    hasPass: false,
    fromName: 'Job Applicant',
    fromEmail: '',
    dryRun: false,
  });

  const selectEmail = (item: QueuedEmail) => {
    setSelectedId(item.id);
    setEditForm({
      to_email: item.to_email,
      subject: item.subject,
      body: item.body,
      attach_resume: Boolean(item.attach_resume),
      attach_cover_letter: Boolean(item.attach_cover_letter),
      scheduled_at: toLocalDatetimeInput(item.scheduled_at),
    });
  };

  const loadEmails = async () => {
    try {
      const list = await api.listEmails();
      setEmails(list);
      onQueueChanged();
      if (list.length > 0 && (!selectedId || !list.some((e) => e.id === selectedId))) {
        selectEmail(list[0]);
      } else if (selectedId) {
        const current = list.find((e) => e.id === selectedId);
        if (current) selectEmail(current);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load email queue', 'error');
    }
  };

  useEffect(() => {
    loadEmails();
    const timer = setInterval(loadEmails, 30000);
    return () => clearInterval(timer);
  }, []);

  const selected = emails.find((e) => e.id === selectedId) || null;

  const handleSaveEdits = async () => {
    if (!selected) return;
    try {
      await api.updateEmail(selected.id, {
        to_email: editForm.to_email,
        subject: editForm.subject,
        body: editForm.body,
        attach_resume: editForm.attach_resume ? 1 : 0,
        attach_cover_letter: editForm.attach_cover_letter ? 1 : 0,
        scheduled_at: editForm.scheduled_at
          ? new Date(editForm.scheduled_at).toISOString()
          : null,
      });
      onNotify(
        editForm.scheduled_at
          ? `Email scheduled for ${new Date(editForm.scheduled_at).toLocaleString()}!`
          : 'Email changes saved!'
      );
      await loadEmails();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save email', 'error');
    }
  };

  const handleSendOne = async (id: number) => {
    try {
      setSendingId(id);
      if (selected && selected.id === id) {
        await api.updateEmail(id, {
          to_email: editForm.to_email,
          subject: editForm.subject,
          body: editForm.body,
          attach_resume: editForm.attach_resume ? 1 : 0,
          attach_cover_letter: editForm.attach_cover_letter ? 1 : 0,
        });
      }
      await api.sendEmail(id);
      onNotify(`Email #${id} sent!`);
      await loadEmails();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send email', 'error');
      await loadEmails();
    } finally {
      setSendingId(null);
    }
  };

  const handleSendAll = async () => {
    try {
      setSendingAll(true);
      const res = await api.sendAllEmails();
      const okCount = res.results.filter((r) => r.ok).length;
      const failCount = res.results.length - okCount;
      onNotify(
        `Processed ${res.total} queued email(s): ${okCount} sent, ${failCount} failed.`,
        failCount > 0 ? 'error' : 'success'
      );
      await loadEmails();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Send all failed', 'error');
    } finally {
      setSendingAll(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Remove this email from the queue?')) return;
    try {
      await api.deleteEmail(id);
      onNotify('Email removed');
      if (selectedId === id) setSelectedId(null);
      await loadEmails();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete email', 'error');
    }
  };

  const handleMarkDone = async (id: number) => {
    try {
      await api.updateEmail(id, { status: 'sent' });
      onNotify(`Email #${id} marked as Done (Applied)!`);
      await loadEmails();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to mark email as done', 'error');
    }
  };

  const handleCreateEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.queueEmail({
        ...newForm,
        scheduled_at: newForm.scheduled_at
          ? new Date(newForm.scheduled_at).toISOString()
          : null,
      });
      setShowNewModal(false);
      setNewForm({
        to_email: '',
        subject: '',
        body: '',
        attach_resume: true,
        attach_cover_letter: true,
        scheduled_at: '',
      });
      onNotify(newForm.scheduled_at ? 'Email scheduled!' : 'Email queued!');
      await loadEmails();
      setSelectedId(created.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to queue email', 'error');
    }
  };

  const openSmtpSettings = async () => {
    try {
      const cfg = await api.getSmtpSettings();
      setSmtp(cfg);
      setShowSmtpModal(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load SMTP settings', 'error');
    }
  };

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.saveSmtpSettings(smtp);
      onNotify('SMTP settings saved!');
      setShowSmtpModal(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save SMTP settings', 'error');
    }
  };

  const handleVerifySmtp = async () => {
    try {
      await api.saveSmtpSettings(smtp);
      const res = await api.verifySmtp();
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'SMTP verification failed', 'error');
    }
  };

  const queuedCount = emails.filter((e) => e.status === 'queued').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Queue emails from <span className="text-primary font-semibold">ChatGPT</span> or{' '}
          <span className="text-foreground font-semibold">this App</span>, edit content, and send
          with resume &amp; cover letter attached.
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={openSmtpSettings}>
            <Settings className="w-3.5 h-3.5" /> SMTP Settings
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setShowNewModal(true)}>
            <Plus className="w-3.5 h-3.5" /> Queue Email
          </Button>
          {queuedCount > 0 && (
            <Button size="sm" onClick={handleSendAll} disabled={sendingAll}>
              <Send className="w-3.5 h-3.5" />
              {sendingAll ? 'Sending...' : `Send All Queued (${queuedCount})`}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-2.5 max-h-[calc(100vh-210px)] overflow-y-auto pr-1">
          {emails.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <Mail className="w-8 h-8 text-primary/50 mx-auto mb-2" />
              <p className="text-sm font-semibold text-foreground">Email queue is empty</p>
              <p className="text-xs text-muted-foreground mt-1">
                Queue an email from a job&apos;s Cover Letter tab or ask ChatGPT to queue one.
              </p>
            </Card>
          ) : (
            emails.map((item) => (
              <div
                key={item.id}
                onClick={() => selectEmail(item)}
                className={`p-4 rounded-xl border cursor-pointer transition-all bg-white ${
                  selectedId === item.id
                    ? 'border-primary ring-2 ring-primary/15 shadow-sm'
                    : 'border-border hover:border-primary/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">{item.subject}</p>
                    <p className="text-xs text-muted-foreground truncate">To: {item.to_email}</p>
                  </div>
                  <Badge
                    variant={
                      item.status === 'sent'
                        ? 'success'
                        : item.status === 'failed'
                        ? 'destructive'
                        : item.status === 'scheduled'
                        ? 'default'
                        : 'warning'
                    }
                  >
                    {item.status}
                  </Badge>
                </div>
                {item.status === 'scheduled' && item.scheduled_at && (
                  <p className="flex items-center gap-1 text-[11px] text-primary font-medium mt-1.5">
                    <Clock className="w-3 h-3" />
                    Scheduled: {new Date(item.scheduled_at).toLocaleString()}
                  </p>
                )}
                <div className="flex items-center justify-between mt-2.5 text-[11px] text-muted-foreground gap-2">
                  <span>
                    Queued by{' '}
                    <strong className="text-foreground">
                      {item.queued_by === 'chatgpt' ? 'ChatGPT' : 'App'}
                    </strong>
                    {item.job_company ? ` · ${item.job_company}` : ''}
                  </span>
                  <div className="flex items-center gap-1.5 text-primary font-medium">
                    <a
                      href={`/api/emails/${item.id}/resume`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-secondary text-primary hover:bg-accent border border-border"
                      title="Download Resume"
                    >
                      <Download className="w-3 h-3" /> Resume
                    </a>
                    {item.status !== 'sent' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMarkDone(item.id);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 cursor-pointer"
                        title="Mark as Done / Sent"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Done
                      </button>
                    )}
                    {Boolean(item.attach_cover_letter) && <span>Cover PDF</span>}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <Card className="lg:col-span-7 p-6">
          {!selected ? (
            <div className="py-20 text-center text-muted-foreground text-sm">
              Select a queued email to inspect, edit, or send.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div>
                  <h3 className="text-base font-bold text-foreground">Email #{selected.id}</h3>
                  {selected.job_title && (
                    <p className="text-xs text-primary font-medium">
                      For: {selected.job_title} at {selected.job_company}
                    </p>
                  )}
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => handleDelete(selected.id)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>

              {selected.error_message && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    selected.status === 'sent'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {selected.status === 'sent' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{selected.error_message}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-foreground mb-1">To Email</label>
                <Input
                  type="email"
                  value={editForm.to_email}
                  onChange={(e) => setEditForm({ ...editForm, to_email: e.target.value })}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Subject</label>
                <Input
                  type="text"
                  value={editForm.subject}
                  onChange={(e) => setEditForm({ ...editForm, subject: e.target.value })}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  Email Body (Editable)
                </label>
                <Textarea
                  rows={10}
                  value={editForm.body}
                  onChange={(e) => setEditForm({ ...editForm, body: e.target.value })}
                  className="leading-relaxed"
                />
              </div>

              <div className="flex flex-wrap items-center gap-6 text-xs text-foreground bg-secondary/60 p-3 rounded-xl border border-border">
                <span className="flex items-center gap-1.5 text-primary font-semibold">
                  <Paperclip className="w-3.5 h-3.5" /> Attachments:
                </span>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={editForm.attach_resume}
                    onChange={(e) =>
                      setEditForm({ ...editForm, attach_resume: e.target.checked })
                    }
                  />
                  Resume ({selected.resume_filename || 'Active Resume'})
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={editForm.attach_cover_letter}
                    onChange={(e) =>
                      setEditForm({ ...editForm, attach_cover_letter: e.target.checked })
                    }
                  />
                  Cover Letter (PDF)
                </label>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px]">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-foreground mb-1">
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    Schedule Send via Gmail SMTP (optional)
                  </label>
                  <Input
                    type="datetime-local"
                    value={editForm.scheduled_at}
                    onChange={(e) => setEditForm({ ...editForm, scheduled_at: e.target.value })}
                  />
                </div>
                {editForm.scheduled_at && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditForm({ ...editForm, scheduled_at: '' })}
                  >
                    Clear Schedule
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button variant="secondary" onClick={handleSaveEdits}>
                  {editForm.scheduled_at ? 'Save Schedule' : 'Save Changes'}
                </Button>
                <a
                  href={`/api/emails/${selected.id}/resume`}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-border bg-white text-sm font-medium text-foreground hover:bg-secondary"
                >
                  <Download className="w-4 h-4 text-primary" />
                  Download Resume
                </a>
                <a
                  href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                    editForm.to_email
                  )}&su=${encodeURIComponent(editForm.subject)}&body=${encodeURIComponent(
                    editForm.body
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-primary/40 bg-secondary text-sm font-medium text-primary hover:bg-accent"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open in Gmail
                </a>
                {selected.status !== 'sent' && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleMarkDone(selected.id)}
                    className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Done
                  </Button>
                )}
                <Button
                  onClick={() => handleSendOne(selected.id)}
                  disabled={sendingId === selected.id}
                >
                  <Send className="w-4 h-4" />
                  {sendingId === selected.id ? 'Sending...' : 'Send Now'}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <Dialog open={showNewModal} onOpenChange={setShowNewModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Queue New Email</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateEmail} className="space-y-3">
            <Input
              required
              type="email"
              placeholder="Recipient Email *"
              value={newForm.to_email}
              onChange={(e) => setNewForm({ ...newForm, to_email: e.target.value })}
            />
            <Input
              required
              placeholder="Subject *"
              value={newForm.subject}
              onChange={(e) => setNewForm({ ...newForm, subject: e.target.value })}
            />
            <Textarea
              required
              rows={7}
              placeholder="Email Body *"
              value={newForm.body}
              onChange={(e) => setNewForm({ ...newForm, body: e.target.value })}
            />
            <div className="flex items-center gap-6 text-xs text-foreground">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={newForm.attach_resume}
                  onChange={(e) => setNewForm({ ...newForm, attach_resume: e.target.checked })}
                />
                Attach Active Resume
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={newForm.attach_cover_letter}
                  onChange={(e) =>
                    setNewForm({ ...newForm, attach_cover_letter: e.target.checked })
                  }
                />
                Attach Cover Letter (PDF)
              </label>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Schedule Send via Gmail SMTP (optional)
              </label>
              <Input
                type="datetime-local"
                value={newForm.scheduled_at}
                onChange={(e) => setNewForm({ ...newForm, scheduled_at: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setShowNewModal(false)}>
                Cancel
              </Button>
              <Button type="submit">Queue Email</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showSmtpModal} onOpenChange={setShowSmtpModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Free Email Sending (SMTP Settings)</DialogTitle>
            <DialogDescription>
              Use a free Gmail account with a 16-character Google App Password, or enable Dry Run
              mode to test without sending real emails.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveSmtp} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Input
                placeholder="SMTP Host (smtp.gmail.com)"
                value={smtp.host}
                onChange={(e) => setSmtp({ ...smtp, host: e.target.value })}
              />
              <Input
                type="number"
                placeholder="Port (587)"
                value={smtp.port}
                onChange={(e) => setSmtp({ ...smtp, port: Number(e.target.value) })}
              />
              <Input
                placeholder="SMTP Username / Gmail"
                value={smtp.user}
                onChange={(e) => setSmtp({ ...smtp, user: e.target.value })}
              />
              <Input
                type="password"
                placeholder="App Password"
                value={smtp.pass}
                onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })}
              />
              <Input
                placeholder="From Name"
                value={smtp.fromName}
                onChange={(e) => setSmtp({ ...smtp, fromName: e.target.value })}
              />
              <Input
                placeholder="From Email (optional)"
                value={smtp.fromEmail}
                onChange={(e) => setSmtp({ ...smtp, fromEmail: e.target.value })}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-primary font-medium cursor-pointer pt-1">
              <input
                type="checkbox"
                className="accent-primary"
                checked={smtp.dryRun}
                onChange={(e) => setSmtp({ ...smtp, dryRun: e.target.checked })}
              />
              Enable Dry Run Mode (simulates sending without actually emailing anyone)
            </label>
            <div className="flex items-center justify-between pt-3">
              <Button type="button" variant="outline" size="sm" onClick={handleVerifySmtp}>
                Test Connection
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" onClick={() => setShowSmtpModal(false)}>
                  Cancel
                </Button>
                <Button type="submit">Save Settings</Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
