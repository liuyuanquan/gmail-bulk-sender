import { NextResponse } from 'next/server';
import { chromium } from 'playwright-core';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const remoteDebuggingUrl = String(body.remoteDebuggingUrl ?? 'http://127.0.0.1:9222');

    const versionRes = await fetch(`${remoteDebuggingUrl}/json/version`);
    if (!versionRes.ok) {
      return NextResponse.json(
        { ok: false, error: `无法访问调试端口：${versionRes.status} ${versionRes.statusText}` },
        { status: 400 }
      );
    }

    const versionJson = (await versionRes.json()) as { webSocketDebuggerUrl?: string };
    if (!versionJson.webSocketDebuggerUrl) {
      return NextResponse.json(
        { ok: false, error: '调试端口已打开，但未返回 webSocketDebuggerUrl' },
        { status: 400 }
      );
    }

    const browser = await chromium.connectOverCDP(remoteDebuggingUrl);
    const contexts = browser.contexts();
    const pageCount = contexts.reduce((sum, context) => sum + context.pages().length, 0);
    await browser.close();

    return NextResponse.json({
      ok: true,
      remoteDebuggingUrl,
      webSocketDebuggerUrl: versionJson.webSocketDebuggerUrl,
      contexts: contexts.length,
      pages: pageCount,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
