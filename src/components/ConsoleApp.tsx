"use client";

import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';

type Template = {
  id: string;
  name: string;
  subject: string;
  body: string;
  attachments?: AttachmentItem[];
  isSystem?: boolean;
};

type RecipientRow = {
  name: string;
  email: string;
  company?: string;
  status?: string;
  time?: string;
  reason?: string;
};

type SendResult = { ok: true } | { ok: false; error: string };
type BatchResult =
  | { ok: true; rows: RecipientRow[]; summary: { total: number; success: number; failed: number; skipped: number } }
  | { ok: false; error: string };

type AttachmentItem = {
  name: string;
  path: string;
  size: number;
};

type NavKey = 'send' | 'templates' | 'recipients' | 'records' | 'settings';

const STORAGE_KEY = 'gmail-bulk-sender-custom-templates-v1';
const SELECTED_TEMPLATE_KEY = 'gmail-bulk-sender-selected-template-id-v1';

const DEFAULT_TEMPLATES: Template[] = [
  { id: 'sys_test', name: '测试问候', subject: '你好，{{name}}', body: '<p>Hi {{name}}，这是一封测试邮件。</p>', attachments: [], isSystem: true },
  { id: 'sys_followup', name: '产品跟进', subject: '{{name}}，新品资料与合作方案', body: '<p>您好 {{name}}，</p><p>这是为您准备的新品资料，期待与 {{company}} 进一步交流。</p><p>祝好</p>', attachments: [], isSystem: true },
];

const SAMPLE_ROWS: RecipientRow[] = [];
const PREVIEW_ROW: RecipientRow = { name: '张三', email: 'demo@example.com', company: '示例公司' };

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: string }> = [
  { key: 'send', label: '发送中心', icon: '✈' },
  { key: 'templates', label: '模板管理', icon: '☰' },
  { key: 'recipients', label: '收件人', icon: '👥' },
  { key: 'records', label: '发送记录', icon: '⟲' },
  { key: 'settings', label: '设置', icon: '⚙' },
];

export default function ConsoleApp({ initialPage = 'send' }: { initialPage?: string }) {
  const [templates, setTemplates] = useState<Template[]>(DEFAULT_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState(DEFAULT_TEMPLATES[0].id);
  const [search, setSearch] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [activeNav, setActiveNav] = useState<NavKey>((['send','templates','recipients','records','settings'].includes(initialPage) ? initialPage : 'send') as NavKey);

  const [templateName, setTemplateName] = useState(DEFAULT_TEMPLATES[0].name);
  const [subject, setSubject] = useState(DEFAULT_TEMPLATES[0].subject);
  const [body, setBody] = useState(DEFAULT_TEMPLATES[0].body);

  const [remoteDebuggingUrl, setRemoteDebuggingUrl] = useState('http://127.0.0.1:9222');
  const [to, setTo] = useState('522703297@qq.com');
  const [delaySeconds, setDelaySeconds] = useState(10);
  const [skipSent, setSkipSent] = useState(true);
  const [rows, setRows] = useState<RecipientRow[]>(SAMPLE_ROWS);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [sending, setSending] = useState(false);
  const [activeAction, setActiveAction] = useState<'health' | 'test' | 'batch' | 'export' | null>(null);
  const [status, setStatus] = useState('等待发送');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const customTemplates = raw ? (JSON.parse(raw) as Template[]) : [];
      const merged = [...DEFAULT_TEMPLATES, ...customTemplates.filter((template) => !DEFAULT_TEMPLATES.some((sys) => sys.id === template.id))];
      setTemplates(merged);
      const savedTemplateId = localStorage.getItem(SELECTED_TEMPLATE_KEY);
      const first = merged.find((template) => template.id === savedTemplateId) ?? merged[0];
      if (first) {
        setSelectedTemplateId(first.id);
        setTemplateName(first.name);
        setSubject(first.subject);
        setBody(first.body);
        setAttachments(first.attachments ?? []);
      }
    } catch {
      setTemplates(DEFAULT_TEMPLATES);
      const first = DEFAULT_TEMPLATES[0];
      setSelectedTemplateId(first.id);
      setTemplateName(first.name);
      setSubject(first.subject);
      setBody(first.body);
      setAttachments(first.attachments ?? []);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;

    const onPopState = () => {
      const nextPage = window.location.pathname.split('/')[1];
      if (nextPage === 'send' || nextPage === 'templates' || nextPage === 'recipients' || nextPage === 'records' || nextPage === 'settings') {
        setActiveNav(nextPage);
      } else {
        setActiveNav('send');
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const customTemplates = templates.filter((template) => !template.isSystem);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(customTemplates));
  }, [hydrated, templates]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(SELECTED_TEMPLATE_KEY, selectedTemplateId);
  }, [hydrated, selectedTemplateId]);

  const filteredTemplates = useMemo(
    () => templates.filter((template) => template.name.includes(search) || template.subject.includes(search)),
    [search, templates]
  );
  const systemTemplates = useMemo(() => filteredTemplates.filter((template) => template.isSystem), [filteredTemplates]);
  const customTemplates = useMemo(() => filteredTemplates.filter((template) => !template.isSystem), [filteredTemplates]);

  const currentTemplate = templates.find((t) => t.id === selectedTemplateId) ?? templates[0];
  const previewRecipient = rows[0] ?? PREVIEW_ROW;
  const previewSubject = applyTemplate(subject, previewRecipient);
  const previewBody = applyTemplate(body, previewRecipient);
  const stats = useMemo(() => {
    const total = rows.length;
    const sent = rows.filter((r) => r.status === '已发送').length;
    const failed = rows.filter((r) => r.status === '发送失败').length;
    const pending = Math.max(0, total - sent - failed);
    return { total, sent, failed, pending };
  }, [rows]);
  const progressPercent = stats.total > 0 ? Math.round(((stats.sent + stats.failed) / stats.total) * 100) : 0;

  function selectTemplate(template: Template, openTemplatePage = false) {
    setSelectedTemplateId(template.id);
    setTemplateName(template.name);
    setSubject(template.subject);
    setBody(template.body);
    setAttachments(template.attachments ?? []);
    setStatus(`已加载模板：${template.name}`);
    if (openTemplatePage) {
      setActiveNav('templates');
    }
    if (openTemplatePage && typeof window !== 'undefined') {
      window.history.pushState({}, '', '/templates');
    }
  }

  function handleNewTemplate() {
    setSelectedTemplateId('new');
    setTemplateName('');
    setSubject('');
    setBody('');
    setAttachments([]);
    setStatus('已进入新建模板');
    setActiveNav('templates');
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/templates');
    }
  }

  function handleSaveDraft() {
    if (!templateName.trim() || !subject.trim() || !body.trim()) {
      setStatus('模板名称、主题、正文都不能为空');
      return;
    }
    const selected = templates.find((item) => item.id === selectedTemplateId);
    const shouldCreateCustom = selectedTemplateId === 'new' || selected?.isSystem;
    const id = shouldCreateCustom ? `tpl_${Date.now()}` : selectedTemplateId;
    const current = templates.find((item) => item.id === id);
    const nextTemplate: Template = { id, name: templateName.trim(), subject, body, attachments, isSystem: current?.isSystem ?? false };
    const exists = templates.some((item) => item.id === id);
    const next = exists ? templates.map((item) => (item.id === id ? nextTemplate : item)) : [nextTemplate, ...templates];
    setTemplates(next);
    setSelectedTemplateId(id);
    setStatus(selected?.isSystem ? '系统模板已另存为我的模板' : '草稿已保存');
  }

  function handleSaveAndUse() {
    handleSaveDraft();
    setStatus('模板已保存并应用');
  }

  async function handleHealthCheck() {
    setSending(true);
    setActiveAction('health');
    setStatus('正在测试 Chrome 连接...');
    try {
      const res = await fetch('/api/health/chrome', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remoteDebuggingUrl }),
      });
      const data = await res.json();
      setStatus(data.ok ? `Chrome 可连接，pages=${data.pages ?? 0}` : `Chrome 连接失败：${data.error ?? 'Unknown error'}`);
    } catch (error) {
      setStatus(`请求失败：${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setSending(false);
      setActiveAction(null);
    }
  }

  async function handleTestSend() {
    const testEmail = to.trim();
    if (!testEmail) {
      setStatus('请先填写测试收件人');
      return;
    }
    if (!subject.trim() || !body.trim()) {
      setStatus('请先选择模板并填写主题、HTML 内容');
      return;
    }

    const testRecipient: RecipientRow = {
      ...previewRecipient,
      email: testEmail,
      name: previewRecipient.name || testEmail.split('@')[0],
    };

    setSending(true);
    setActiveAction('test');
    setStatus(`正在发送测试邮件到 ${testEmail}，请稍候...`);
    try {
      const res = await fetch('/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          remoteDebuggingUrl,
          to: testEmail,
          subject: applyTemplate(subject, testRecipient),
          body: applyTemplate(body, testRecipient),
          bodyMode: 'html',
          attachmentPaths: attachments.map((item) => ({ path: item.path, name: item.name })),
        }),
      });
      const data = (await res.json()) as SendResult;
      setStatus(data.ok ? `测试邮件已提交发送：${testEmail}，如果未收到请检查垃圾箱/发件箱` : `发送失败：${data.error}`);
    } catch (error) {
      setStatus(`请求失败：${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setSending(false);
      setActiveAction(null);
    }
  }

  async function handleBatchSend() {
    if (rows.length === 0) {
      setStatus('没有可发送的收件人');
      return;
    }
    setSending(true);
    setActiveAction('batch');
    setStatus(`正在批量发送，共 ${rows.length} 条，间隔 ${delaySeconds}s...`);
    try {
      const res = await fetch('/api/send/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remoteDebuggingUrl, subject, body, recipients: rows, delaySeconds, skipSent, attachmentPaths: attachments.map((item) => ({ path: item.path, name: item.name })) }),
      });
      const data = (await res.json()) as BatchResult;
      if (!data.ok) {
        setStatus(`批量发送失败：${data.error}`);
        return;
      }
      setRows(data.rows);
      setStatus(`批量完成：共 ${data.summary.total}，成功 ${data.summary.success}，失败 ${data.summary.failed}，跳过 ${data.summary.skipped}`);
    } catch (error) {
      setStatus(`请求失败：${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setSending(false);
      setActiveAction(null);
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/parse', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.ok) {
      setRows(data.rows as RecipientRow[]);
      setStatus(`已导入 ${data.rows.length} 条数据`);
    } else {
      setStatus(`导入失败：${data.error ?? 'Unknown error'}`);
    }
  }

  async function handleAttachmentUpload(fileList: FileList | null) {
    if (!fileList?.length) return;
    setUploadingAttachments(true);
    const formData = new FormData();
    Array.from(fileList).forEach((file) => formData.append('files', file));
    try {
      const res = await fetch('/api/attachments/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (data.ok) {
        setAttachments((prev) => [...prev, ...(data.attachments as AttachmentItem[])]);
        setStatus(`已上传 ${data.attachments.length} 个附件，保存模板后会随模板一起复用`);
      } else {
        setStatus(`附件上传失败：${data.error ?? 'Unknown error'}`);
      }
    } catch (error) {
      setStatus(`附件上传失败：${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setUploadingAttachments(false);
    }
  }

  function removeAttachment(path: string) {
    setAttachments((prev) => prev.filter((item) => item.path !== path));
    setStatus('附件已移除');
  }

  function handleExportExcel() {
    setActiveAction('export');
    setStatus('正在导出 Excel...');
    const exportRows = rows.map((row) => ({
      name: row.name ?? '',
      email: row.email ?? '',
      status: row.status ?? '',
      time: row.time ?? '',
      reason: row.reason ?? '',
    }));
    const worksheet = XLSX.utils.json_to_sheet(exportRows, { header: ['name', 'email', 'status', 'time', 'reason'] });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
    XLSX.writeFile(workbook, `bulk-sender-result-${Date.now()}.xlsx`);
    setStatus('Excel 已导出');
    window.setTimeout(() => setActiveAction(null), 600);
  }

  function handleDelete(templateId: string) {
    if (typeof window !== 'undefined') {
      const ok = window.confirm('确定要删除这个模板吗？删除后无法恢复。');
      if (!ok) return;
    }
    const next = templates.filter((item) => item.id !== templateId);
    const target = templates.find((item) => item.id === templateId);
    if (target?.isSystem) {
      setStatus('系统模板不能删除');
      return;
    }

    if (next.length === 0) {
      setTemplates(DEFAULT_TEMPLATES);
      setSelectedTemplateId(DEFAULT_TEMPLATES[0].id);
      setTemplateName(DEFAULT_TEMPLATES[0].name);
      setSubject(DEFAULT_TEMPLATES[0].subject);
      setBody(DEFAULT_TEMPLATES[0].body);
      setAttachments(DEFAULT_TEMPLATES[0].attachments ?? []);
      setStatus('模板已删除，请新建模板');
      return;
    }
    const fallback = next[0] ?? DEFAULT_TEMPLATES[0];
    setTemplates(next);
    selectTemplate(fallback);
    setStatus('模板已删除');
  }

  function navigateTo(page: NavKey) {
    setActiveNav(page);
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', `/${page}`);
    }
  }


function TemplateGroup({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-3 flex items-center justify-between px-1 text-sm text-slate-400">
        <span>{title}</span>
        <span>{count} 个</span>
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function TemplateRow({ template, active, onSelect, onDelete }: { template: Template; active: boolean; onSelect: (template: Template) => void; onDelete: (templateId: string) => void; }) {
  return (
    <div onClick={() => onSelect(template)} className={`group cursor-pointer rounded-2xl border p-4 transition-all duration-200 ${active ? 'border-cyan-400/70 bg-gradient-to-r from-[#1f3b5d] to-[#20324c] shadow-[0_0_0_1px_rgba(34,211,238,0.18),0_14px_34px_rgba(0,0,0,0.22)] ring-1 ring-cyan-400/20' : 'border-white/8 bg-white/[0.03] hover:border-cyan-400/20 hover:bg-white/[0.05]'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="text-base font-semibold text-slate-100">{template.name}</div>
            {template.isSystem ? <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">系统</span> : null}
          </div>
          <div className="mt-1 line-clamp-1 text-sm text-slate-400">{template.subject}</div>
        </div>
        {template.isSystem ? null : (
          <div className="flex shrink-0 gap-2">
            <button onClick={(e) => { e.stopPropagation(); onDelete(template.id); }} className="h-9 w-16 rounded-lg border border-white/8 px-3 text-xs transition-all duration-150 hover:border-rose-400/40 hover:bg-white/5 active:scale-95">删除</button>
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="rounded-2xl border border-dashed border-white/10 bg-[#101b2d] px-4 py-5 text-sm text-slate-500">{text}</div>;
}


  if (!hydrated) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#0c1422] text-slate-300">
        <div className="rounded-[22px] border border-white/8 bg-[#162236] px-6 py-5 text-sm shadow-[0_12px_40px_rgba(0,0,0,0.2)]">正在加载模板数据...</div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#0c1422] text-slate-100">
      <div className="flex min-h-screen">
        <aside className="flex w-[280px] flex-col border-r border-white/8 bg-[#101a2d] px-6 py-6">
          <div className="mb-10 flex items-center gap-3 text-xl font-semibold text-white">
            <span className="text-2xl">✉</span>
            <span>Mailer Console</span>
          </div>

          <nav className="space-y-2">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => navigateTo(item.key)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-4 py-4 text-left transition-all duration-150 ${active ? 'bg-[#1b2a40] text-sky-300 shadow-[inset_0_0_0_1px_rgba(59,130,246,0.25)]' : 'text-slate-300 hover:bg-white/5 hover:text-white'}`}
                >
                  <span className="text-lg">{item.icon}</span>
                  <span className="text-lg font-medium">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-auto border-t border-white/8 pt-5 text-slate-400">
            <div className="mb-4 rounded-2xl bg-white/5 px-4 py-3 text-sm">使用帮助</div>
            <div className="flex items-center gap-3 rounded-2xl bg-white/5 px-4 py-3 text-sm text-slate-200">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10">L</div>
              <div className="min-w-0">
                <div className="truncate font-medium text-white">522703297@qq.com</div>
                <div className="text-xs text-slate-500">当前账号</div>
              </div>
            </div>
          </div>
        </aside>

        <div className="flex-1 overflow-auto">
          <div className="border-b border-white/8 bg-[#101a2d]/95 px-8 py-6 backdrop-blur">
            <div className="flex items-start justify-between gap-6">
              <div>
                <h1 className="text-3xl font-semibold text-white">{activeNav === 'templates' ? '模板管理' : activeNav === 'settings' ? '设置' : '发送中心'}</h1>
                <p className="mt-2 text-slate-400">
                  {activeNav === 'templates' ? '创建、整理和复用邮件模板' : activeNav === 'settings' ? '管理连接、发送规则和个人偏好' : '配置并执行批量邮件任务'}
                </p>
              </div>
              <div className="flex gap-3 text-sm">
                <TopPill label="Chrome 已连接" tone="success" />
                <TopPill label="等待发送" tone="warning" />
              </div>
            </div>
          </div>

          <div className="px-8 py-8">
            {activeNav === 'send' && (
              <div className="space-y-5">
                <div className="grid gap-5 xl:grid-cols-4">
                  <StatCard title="收件人" value={stats.total} tone="sky" icon="👥" />
                  <StatCard title="已发送" value={stats.sent} tone="emerald" icon="✈" />
                  <StatCard title="失败" value={stats.failed} tone="rose" icon="✕" />
                  <StatCard title="待发送" value={stats.pending} tone="amber" icon="◔" />
                </div>

                <div className="grid gap-5 xl:grid-cols-[1.2fr_0.9fr]">
                  <section className="rounded-[22px] border border-white/8 bg-[#162236] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
                    <h2 className="mb-6 text-xl font-semibold text-white">发送任务</h2>
                    <div className="space-y-5">
                      <div className="grid gap-4 md:grid-cols-[160px_1fr] md:items-center">
                        <div className="text-slate-400">选择模板</div>
                        <select value={selectedTemplateId} onChange={(e) => selectTemplate(templates.find((t) => t.id === e.target.value) ?? templates[0])} className="w-full rounded-2xl border border-white/8 bg-[#101b2d] px-4 py-3.5 text-sm outline-none focus:border-cyan-400">
                          {templates.map((template) => (
                            <option key={template.id} value={template.id}>{template.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="grid gap-4 md:grid-cols-[160px_1fr] md:items-center">
                        <div className="text-slate-400">邮件主题预览</div>
                        <div className="rounded-2xl border border-white/8 bg-[#101b2d] px-4 py-3.5 text-slate-300">{previewSubject}</div>
                      </div>

                      <div className="grid gap-4 md:grid-cols-[160px_1fr] md:items-center">
                        <div className="text-slate-400">HTML 内容</div>
                        <textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-72 w-full rounded-2xl border border-white/8 bg-[#101b2d] px-4 py-4 font-mono text-[14px] leading-7 outline-none focus:border-cyan-400" spellCheck={false} />
                      </div>

                      <div className="grid gap-4 md:grid-cols-[160px_1fr] md:items-center">
                        <div className="text-slate-400">测试收件人</div>
                        <TextField value={to} onChange={setTo} />
                      </div>

                      <div className="grid gap-4 md:grid-cols-[160px_1fr] md:items-center">
                        <div className="text-slate-400">远程调试</div>
                        <TextField value={remoteDebuggingUrl} onChange={setRemoteDebuggingUrl} />
                      </div>

                      <div className="grid gap-4 md:grid-cols-[160px_1fr] md:items-center">
                        <div className="text-slate-400">发送间隔</div>
                        <div className="flex items-center gap-3">
                          <TextField value={String(delaySeconds)} onChange={(v) => setDelaySeconds(Number(v) || 0)} />
                          <span className="text-slate-400">秒</span>
                        </div>
                      </div>

                      {attachments.length > 0 ? (
                        <div className="grid gap-4 md:grid-cols-[160px_1fr] md:items-start">
                          <div className="pt-3 text-slate-400">模板附件</div>
                          <div className="rounded-2xl border border-white/8 bg-[#101b2d] px-4 py-3 text-sm text-slate-300">
                            <div className="mb-2 text-xs text-slate-500">当前模板已带入 {attachments.length} 个附件，附件请到「模板管理」中修改</div>
                            <div className="space-y-2">
                              {attachments.map((item) => (
                                <div key={item.path} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3 py-2">
                                  <span className="min-w-0 truncate">📎 {item.name}</span>
                                  <span className="shrink-0 text-xs text-slate-500">{formatSize(item.size)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      <label className="flex items-center gap-3 rounded-2xl border border-white/8 bg-[#101b2d] px-4 py-3.5 text-slate-300">
                        <input type="checkbox" checked={skipSent} onChange={(e) => setSkipSent(e.target.checked)} />
                        跳过已发送
                      </label>

                      <div className="flex flex-wrap gap-3 pt-2">
                        <button onClick={handleHealthCheck} disabled={sending} className={`rounded-2xl border border-white/8 px-5 py-3 font-medium text-slate-100 transition-all duration-150 hover:bg-white/10 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 ${activeAction === 'health' ? 'bg-cyan-400/15 ring-2 ring-cyan-400/40' : 'bg-white/[0.04]'}`}>{activeAction === 'health' ? '测试中...' : '测试连接'}</button>
                        <button onClick={handleTestSend} disabled={sending} className={`rounded-2xl px-5 py-3 font-semibold text-slate-950 transition-all duration-150 hover:brightness-110 active:scale-[0.98] disabled:cursor-wait disabled:opacity-75 ${activeAction === 'test' ? 'bg-cyan-300 ring-2 ring-cyan-200/60' : 'bg-[#2f9bf1]'}`}>{activeAction === 'test' ? '发送中...' : '发送测试邮件'}</button>
                        <button onClick={handleBatchSend} disabled={sending} className={`rounded-2xl px-5 py-3 font-semibold text-slate-950 transition-all duration-150 hover:brightness-110 active:scale-[0.98] disabled:cursor-wait disabled:opacity-75 ${activeAction === 'batch' ? 'bg-emerald-300 ring-2 ring-emerald-200/60' : 'bg-emerald-500'}`}>{activeAction === 'batch' ? '批量发送中...' : '开始批量发送'}</button>
                        <button onClick={handleExportExcel} disabled={activeAction === 'export'} className={`rounded-2xl border border-white/8 px-5 py-3 font-medium text-slate-100 transition-all duration-150 hover:bg-white/10 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 ${activeAction === 'export' ? 'bg-cyan-400/15 ring-2 ring-cyan-400/40' : 'bg-white/[0.04]'}`}>{activeAction === 'export' ? '导出中...' : '导出 Excel'}</button>
                      </div>
                    </div>
                  </section>

                  <section className="rounded-[22px] border border-white/8 bg-[#162236] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
                    <h2 className="mb-6 text-xl font-semibold text-white">发送前检查</h2>
                    <div className="space-y-3">
                      <CheckItem ok={!!currentTemplate} text="模板已选择" />
                      <CheckItem ok={!!subject.trim()} text="主题已填写" />
                      <CheckItem ok={!!body.trim()} text="HTML 内容已填写" />
                      <CheckItem ok={rows.length > 0} text="已导入收件人数据" />
                      <CheckItem ok={stats.failed === 0} text={stats.failed === 0 ? '当前无失败记录' : `${stats.failed} 条记录失败`} />
                    </div>
                    <div className="mt-6 rounded-2xl border border-white/8 bg-[#101b2d] p-4 text-sm text-slate-400">
                      <div className="mb-2 text-slate-300">状态</div>
                      <div>{status}</div>
                    </div>
                  </section>
                </div>

                <div className="grid gap-5 xl:grid-cols-[1.2fr_0.9fr]">
                  <section className="rounded-[22px] border border-white/8 bg-[#162236] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <h2 className="text-xl font-semibold text-white">当前进度</h2>
                        <p className="mt-1 text-sm text-slate-400">{stats.sent + stats.failed} / {stats.total}</p>
                      </div>

                    </div>

                    <div className="mt-5 h-3 overflow-hidden rounded-full bg-[#0f1828]">
                      <div className="h-full rounded-full bg-gradient-to-r from-sky-500 via-cyan-400 to-emerald-400 transition-all duration-300" style={{ width: `${progressPercent}%` }} />
                    </div>

                    <div className="mt-4 flex items-center justify-between text-sm text-slate-400">
                      <div>当前处理：{rows[0] ? `${rows[0].name || '-'} / ${rows[0].email || '-'}` : '暂无收件人数据'}</div>
                      <div className="text-emerald-300">{progressPercent}%</div>
                    </div>
                  </section>

                  <section className="rounded-[22px] border border-white/8 bg-[#162236] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
                    <h2 className="mb-6 text-xl font-semibold text-white">发送前检查</h2>
                    <div className="space-y-3">
                      <CheckItem ok={!!currentTemplate} text="模板已选择" />
                      <CheckItem ok={!!subject.trim()} text="主题已填写" />
                      <CheckItem ok={!!body.trim()} text="HTML 内容已填写" />
                      <CheckItem ok={rows.length > 0} text="已导入收件人数据" />
                      <CheckItem ok={stats.failed === 0} text={stats.failed === 0 ? '当前无失败记录' : `${stats.failed} 条记录失败`} />
                    </div>
                    <div className="mt-6 rounded-2xl border border-white/8 bg-[#101b2d] p-4 text-sm text-slate-400">
                      <div className="mb-2 text-slate-300">状态</div>
                      <div>{status}</div>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {activeNav === 'templates' && (
              <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
                <section className="rounded-[22px] border border-white/8 bg-[#162236] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
                  <div className="mb-5 flex items-center justify-between">
                    <h2 className="text-xl font-semibold text-white">模板列表</h2>
                    <button onClick={handleNewTemplate} className="rounded-2xl bg-[#2f9bf1] px-5 py-3 font-semibold text-slate-950 transition-all duration-150 hover:brightness-110 active:scale-[0.98]">+ 新建模板</button>
                  </div>
                  <div className="relative mb-5">
                    <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">⌕</span>
                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索模板名称" className="w-full rounded-2xl border border-white/8 bg-[#101b2d] px-11 py-3.5 text-sm outline-none focus:border-cyan-400" />
                  </div>
                  <div className="space-y-5">
                    <TemplateGroup title="系统模板" count={systemTemplates.length}>
                      {systemTemplates.map((template) => {
                        const active = template.id === selectedTemplateId;
                        return <TemplateRow key={template.id} template={template} active={active} onSelect={(item) => selectTemplate(item, true)} onDelete={handleDelete} />;
                      })}
                    </TemplateGroup>
                    <TemplateGroup title="我的模板" count={customTemplates.length}>
                      {customTemplates.length > 0 ? customTemplates.map((template) => {
                        const active = template.id === selectedTemplateId;
                        return <TemplateRow key={template.id} template={template} active={active} onSelect={(item) => selectTemplate(item, true)} onDelete={handleDelete} />;
                      }) : <EmptyState text="暂无自定义模板，点击右上角新建模板" />}
                    </TemplateGroup>
                  </div>
                </section>

                <section className="rounded-[22px] border border-white/8 bg-[#162236] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-semibold text-white">模板编辑</h2>
                    <div className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-300">HTML 模板预览</div>
                  </div>

                  <div className="mt-6 space-y-4">
                    <TextField label="模板名称" value={templateName} onChange={setTemplateName} />
                    <TextField label="邮件主题" value={subject} onChange={setSubject} />
                    <label className="block">
                      <span className="mb-2 block text-sm text-slate-400">HTML 正文</span>
                      <textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-80 w-full rounded-2xl border border-white/8 bg-[#101b2d] px-4 py-4 font-mono text-[14px] leading-7 outline-none focus:border-cyan-400" spellCheck={false} />
                    </label>
                    <div className="flex flex-wrap gap-3">
                      {['{{name}}', '{{email}}', '{{company}}'].map((variable) => (
                        <button key={variable} onClick={() => setBody((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${variable}`)} className="rounded-full border border-white/8 bg-white/[0.04] px-4 py-2 text-sm text-slate-200 hover:bg-white/10">{variable}</button>
                      ))}
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <span className="text-sm text-slate-400">模板附件</span>
                        <span className="text-xs text-slate-500">保存后会跟随模板，发送时自动带入</span>
                      </div>
                      <label className={`block cursor-pointer rounded-2xl border border-dashed px-4 py-4 text-center text-sm transition ${uploadingAttachments ? 'border-cyan-400/50 bg-cyan-400/5 text-cyan-200' : 'border-white/10 bg-[#101b2d] text-slate-400 hover:border-cyan-400/40 hover:bg-white/[0.04]'}`}>
                        {uploadingAttachments ? '附件上传中...' : '上传模板附件，可多选'}
                        <span className="ml-1 text-cyan-400">选择文件</span>
                        <input type="file" multiple className="hidden" onChange={(e) => void handleAttachmentUpload(e.target.files)} />
                      </label>

                      {attachments.length > 0 ? (
                        <div className="mt-3 space-y-2">
                          {attachments.map((item) => (
                            <div key={item.path} className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2 text-sm text-slate-300">
                              <div className="min-w-0 truncate">📎 {item.name}</div>
                              <div className="flex shrink-0 items-center gap-3 text-xs text-slate-500">
                                <span>{formatSize(item.size)}</span>
                                <button onClick={() => removeAttachment(item.path)} className="rounded-lg px-2 py-1 text-rose-300 transition hover:bg-rose-500/10 hover:text-rose-200 active:scale-95">移除</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="mt-3 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2 text-xs text-slate-500">当前模板暂无附件</div>
                      )}
                    </div>

                    <div className="flex gap-3 pt-2">
                      <button onClick={handleSaveDraft} className="rounded-2xl border border-white/8 bg-white/[0.04] px-6 py-3 font-medium text-slate-100 transition-all duration-150 hover:bg-white/10 active:scale-[0.98]">保存草稿</button>
                      <button onClick={handleSaveAndUse} className="rounded-2xl bg-[#2f9bf1] px-6 py-3 font-semibold text-slate-950 transition-all duration-150 hover:brightness-110 active:scale-[0.98]">保存并使用</button>
                    </div>
                  </div>

                  <div className="mt-6 rounded-[22px] border border-white/8 bg-[#101b2d] p-5">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-lg font-semibold text-white">HTML 渲染预览</h3>
                      <span className="rounded-full bg-white/5 px-3 py-1 text-xs text-slate-400">实时渲染</span>
                    </div>
                    <div className="overflow-hidden rounded-2xl bg-[#f7f6f2] text-slate-900 shadow-[0_24px_80px_rgba(0,0,0,0.35)] ring-1 ring-black/5">
                      <div className="border-b border-slate-200 px-6 py-4">
                        <div className="text-sm text-slate-500">主题</div>
                        <div className="mt-1 text-lg font-medium text-slate-900">{applyTemplate(subject, previewRecipient)}</div>
                      </div>
                      <div className="px-6 py-6 text-[15px] leading-8">
                        <div dangerouslySetInnerHTML={{ __html: renderPreviewHtml(body, previewRecipient) }} />
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {activeNav === 'recipients' && (
              <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
                <section className="rounded-[22px] border border-white/8 bg-[#162236] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
                  <h2 className="mb-6 text-xl font-semibold text-white">收件人数据</h2>
                  <label className="block rounded-[22px] border border-dashed border-white/10 bg-[#101b2d] p-5 text-center text-slate-400">
                    拖拽 Excel / CSV 文件到此处，或点击选择
                    <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void handleFileUpload(e.target.files?.[0] ?? null)} />
                  </label>
                  <div className="mt-5 grid gap-3 md:grid-cols-4">
                    <StatMini label="总数" value={stats.total} />
                    <StatMini label="已发送" value={stats.sent} tone="emerald" />
                    <StatMini label="失败" value={stats.failed} tone="rose" />
                    <StatMini label="待发送" value={stats.pending} tone="sky" />
                  </div>
                  <div className="mt-5 overflow-hidden rounded-[22px] border border-white/8">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-white/5 text-slate-400">
                        <tr>
                          <th className="px-4 py-3">姓名</th>
                          <th className="px-4 py-3">邮箱</th>
                          <th className="px-4 py-3">状态</th>
                          <th className="px-4 py-3">时间</th>
                          <th className="px-4 py-3">原因</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, idx) => (
                          <tr key={`${row.email}-${idx}`} className="border-t border-white/8 text-slate-300">
                            <td className="px-4 py-3">{row.name || '-'}</td>
                            <td className="px-4 py-3">{row.email || '-'}</td>
                            <td className="px-4 py-3">{row.status || '-'}</td>
                            <td className="px-4 py-3">{row.time || '-'}</td>
                            <td className="px-4 py-3">{row.reason || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="rounded-[22px] border border-white/8 bg-[#162236] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
                  <h2 className="mb-6 text-xl font-semibold text-white">发送前检查</h2>
                  <div className="space-y-3">
                    <CheckItem ok={rows.length > 0} text="已导入收件人数据" />
                    <CheckItem ok={!!remoteDebuggingUrl.trim()} text="远程调试地址已填写" />
                    <CheckItem ok={!!to.trim()} text="测试收件人已填写" />
                    <CheckItem ok={stats.failed === 0} text={stats.failed === 0 ? '当前无失败记录' : `${stats.failed} 条记录失败`} />
                  </div>
                  <div className="mt-6 rounded-2xl border border-white/8 bg-[#101b2d] p-4 text-sm text-slate-400">
                    <div className="mb-2 text-slate-300">状态</div>
                    <div>{status}</div>
                  </div>
                </section>
              </div>
            )}

            {activeNav === 'records' && <SimplePlaceholder title="发送记录" desc="这里可以后续接入任务历史和日志列表。" />}
            {activeNav === 'settings' && <SimplePlaceholder title="设置" desc="这里可以后续接入 Chrome、规则和数据偏好设置。" />}
          </div>
        </div>
      </div>
    </main>
  );
}

function SimplePlaceholder({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="rounded-[22px] border border-white/8 bg-[#162236] p-8 text-slate-300 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
      <div className="text-xl font-semibold text-white">{title}</div>
      <div className="mt-2 text-slate-400">{desc}</div>
    </div>
  );
}

function TopPill({ label, tone }: { label: string; tone: 'success' | 'warning' }) {
  const cls = tone === 'success' ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-200' : 'border-amber-500/20 bg-amber-500/10 text-amber-100';
  const dot = tone === 'success' ? 'bg-emerald-400' : 'bg-amber-300';
  return (
    <div className={`flex items-center rounded-full border px-5 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.18)] backdrop-blur ${cls}`}>
      <span className={`mr-3 inline-flex h-2.5 w-2.5 rounded-full ${dot}`} />
      <span>{label}</span>
    </div>
  );
}

function TextField({ label, value, onChange, placeholder }: { label?: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="block w-full">
      {label ? <span className="mb-2 block text-sm text-slate-400">{label}</span> : null}
      <input
        className="w-full rounded-2xl border border-white/8 bg-[#101b2d] px-4 py-3.5 text-sm outline-none placeholder:text-slate-500 focus:border-cyan-400"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function StatCard({ title, value, tone, icon }: { title: string; value: number; tone: 'sky' | 'emerald' | 'rose' | 'amber'; icon: string }) {
  const toneClass =
    tone === 'sky'
      ? 'from-sky-500/20 to-sky-500/10 text-sky-300'
      : tone === 'emerald'
        ? 'from-emerald-500/20 to-emerald-500/10 text-emerald-300'
        : tone === 'rose'
          ? 'from-rose-500/20 to-rose-500/10 text-rose-300'
          : 'from-amber-500/20 to-amber-500/10 text-amber-300';
  return (
    <div className="rounded-[22px] border border-white/8 bg-[#162236] px-5 py-5 shadow-[0_12px_40px_rgba(0,0,0,0.2)]">
      <div className="flex items-center gap-4">
        <div className={`flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br ${toneClass}`}>
          <span className="text-2xl">{icon}</span>
        </div>
        <div>
          <div className="text-sm text-slate-400">{title}</div>
          <div className="mt-1 text-3xl font-semibold text-white">{value}</div>
        </div>
      </div>
    </div>
  );
}

function StatMini({ label, value, tone }: { label: string; value: number; tone?: 'emerald' | 'rose' | 'sky' }) {
  const color = tone === 'emerald' ? 'text-emerald-300' : tone === 'rose' ? 'text-rose-300' : tone === 'sky' ? 'text-sky-300' : 'text-slate-100';
  return (
    <div className="rounded-2xl border border-white/8 bg-[#0f1828] px-3 py-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${color}`}>{value}</div>
    </div>
  );
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function CheckItem({ ok, text }: { ok: boolean; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-4 py-3 text-slate-300">
      <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-400'}`}>{ok ? '✓' : 'i'}</span>
      <span>{text}</span>
    </div>
  );
}

function applyTemplate(input: string, recipient: RecipientRow) {
  return input.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key: string) => {
    const value = (recipient as Record<string, unknown>)[key];
    return value == null ? '' : String(value);
  });
}

function countVariables(text: string) {
  const matches = text.match(/{{\s*([a-zA-Z0-9_]+)\s*}}/g);
  return new Set(matches ?? []).size;
}

function renderPreviewHtml(html: string, recipient: RecipientRow) {
  return applyTemplate(html, recipient)
    .replace(/\n/g, '<br />')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/on\w+=/gi, '');
}
