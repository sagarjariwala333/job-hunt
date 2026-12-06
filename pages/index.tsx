import React, { useEffect, useState } from 'react';
import { Briefcase, FileText, Mail, Plug, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { JobsView } from '@/components/JobsView';
import { ResumesView } from '@/components/ResumesView';
import { EmailQueueView } from '@/components/EmailQueueView';
import { McpGuideView } from '@/components/McpGuideView';

type NavTab = 'jobs' | 'resumes' | 'emails' | 'mcp';

export default function HomePage() {
  const [tab, setTab] = useState<NavTab>('jobs');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [queuedCount, setQueuedCount] = useState(0);

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3500);
  };

  const refreshCounts = async () => {
    try {
      const emails = await api.listEmails();
      setQueuedCount(emails.filter((e) => e.status === 'queued').length);
    } catch {
      // ignore initial count errors
    }
  };

  useEffect(() => {
    refreshCounts();
  }, []);

  return (
    <div className="min-h-screen bg-muted/40 text-foreground flex flex-col">
      <header className="border-b border-border bg-white/95 backdrop-blur sticky top-0 z-40 shadow-2xs">
        <div className="w-full px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-foreground">JobHunt MCP</h1>
              <p className="text-[11px] text-muted-foreground">
                Next.js Full-Stack · ChatGPT MCP + Local SQLite
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1.5">
            <Button
              variant={tab === 'jobs' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setTab('jobs')}
            >
              <Briefcase className="w-4 h-4" />
              Jobs
            </Button>
            <Button
              variant={tab === 'resumes' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setTab('resumes')}
            >
              <FileText className="w-4 h-4" />
              Resume
            </Button>
            <Button
              variant={tab === 'emails' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setTab('emails')}
            >
              <Mail className="w-4 h-4" />
              Email Queue
              {queuedCount > 0 && (
                <Badge
                  variant={tab === 'emails' ? 'secondary' : 'default'}
                  className="ml-1 px-1.5 py-0 text-[10px]"
                >
                  {queuedCount}
                </Badge>
              )}
            </Button>
            <Button
              variant={tab === 'mcp' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setTab('mcp')}
            >
              <Plug className="w-4 h-4" />
              ChatGPT MCP
            </Button>
          </nav>
        </div>
      </header>

      <main className="flex-1 w-full px-4 py-5">
        {tab === 'jobs' && <JobsView onNotify={notify} onEmailQueued={refreshCounts} />}
        {tab === 'resumes' && <ResumesView onNotify={notify} />}
        {tab === 'emails' && <EmailQueueView onNotify={notify} onQueueChanged={refreshCounts} />}
        {tab === 'mcp' && <McpGuideView />}
      </main>

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-white border-primary/30 text-primary'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
