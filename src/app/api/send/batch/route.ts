import { NextResponse } from 'next/server';
import { sendGmailMessage } from '@/lib/gmail';
import { applyTemplate, isValidEmail, nowText } from '@/lib/template';
import type { RecipientRow } from '@/lib/spreadsheet';

export const runtime = 'nodejs';
export const maxDuration = 60;

type BatchSendBody = {
  remoteDebuggingUrl?: string;
  subject?: string;
  body?: string;
  recipients?: RecipientRow[];
  delaySeconds?: number;
  skipSent?: boolean;
  attachmentPaths?: Array<string | { path: string; name?: string }>;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function POST(req: Request) {
  try {
    const payload = (await req.json()) as BatchSendBody;
    const remoteDebuggingUrl = String(payload.remoteDebuggingUrl ?? 'http://127.0.0.1:9222');
    const subjectTemplate = String(payload.subject ?? '');
    const bodyTemplate = String(payload.body ?? '');
    const recipients = Array.isArray(payload.recipients) ? payload.recipients : [];
    const delaySeconds = Math.max(0, Math.min(300, Number(payload.delaySeconds ?? 5)));
    const skipSent = payload.skipSent ?? true;
    const attachmentPaths = Array.isArray(payload.attachmentPaths) ? payload.attachmentPaths : [];

    if (!subjectTemplate || !bodyTemplate) {
      return NextResponse.json({ ok: false, error: '主题和正文不能为空' }, { status: 400 });
    }

    if (recipients.length === 0) {
      return NextResponse.json({ ok: false, error: '收件人列表为空' }, { status: 400 });
    }

    const rows: RecipientRow[] = [];
    let success = 0;
    let failed = 0;
    let skipped = 0;

    for (const recipient of recipients) {
      const row: RecipientRow = { ...recipient };
      const email = String(row.email ?? '').trim();
      const alreadySent = String(row.status ?? '').trim() === '已发送';

      if (skipSent && alreadySent) {
        row.reason = row.reason || '已跳过：原状态为已发送';
        rows.push(row);
        skipped += 1;
        continue;
      }

      if (!email) {
        row.status = '发送失败';
        row.time = nowText();
        row.reason = '发送失败：email 为空';
        rows.push(row);
        failed += 1;
        continue;
      }

      if (!isValidEmail(email)) {
        row.status = '发送失败';
        row.time = nowText();
        row.reason = `${email} 发送失败：邮箱格式不正确`;
        rows.push(row);
        failed += 1;
        continue;
      }

      try {
        const variables = {
          name: row.name,
          email: row.email,
          company: row.name,
          status: row.status,
          time: row.time,
          reason: row.reason,
        };
        const renderedSubject = applyTemplate(subjectTemplate, variables);
        const renderedBody = applyTemplate(bodyTemplate, variables);

        await sendGmailMessage({
          remoteDebuggingUrl,
          to: email,
          subject: renderedSubject,
          body: renderedBody,
          attachmentPaths,
        });

        row.status = '已发送';
        row.time = nowText();
        row.reason = '';
        success += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        row.status = '发送失败';
        row.time = nowText();
        row.reason = `${email} 发送失败: ${message}`;
        failed += 1;
      }

      rows.push(row);

      if (delaySeconds > 0) {
        await sleep(delaySeconds * 1000);
      }
    }

    return NextResponse.json({ ok: true, rows, summary: { total: recipients.length, success, failed, skipped } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
