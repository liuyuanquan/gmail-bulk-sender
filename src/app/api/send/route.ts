import { NextResponse } from 'next/server';
import { sendGmailMessage } from '@/lib/gmail';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const remoteDebuggingUrl = String(body.remoteDebuggingUrl ?? 'http://127.0.0.1:9222');
    const to = String(body.to ?? '');
    const subject = String(body.subject ?? '');
    const message = String(body.body ?? '');
    const bodyMode = body.bodyMode === 'html' ? 'html' : 'text';
    const attachmentPaths = Array.isArray(body.attachmentPaths) ? body.attachmentPaths : [];

    if (!to || !subject || !message) {
      return NextResponse.json(
        { ok: false, error: 'to/subject/body 不能为空' },
        { status: 400 }
      );
    }

    const result = await sendGmailMessage({
      remoteDebuggingUrl,
      to,
      subject,
      body: message,
      bodyMode,
      attachmentPaths,
    });

    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
