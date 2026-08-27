import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const files = formData.getAll('files').filter((item): item is File => item instanceof File);

    if (files.length === 0) {
      return NextResponse.json({ ok: false, error: '未选择附件' }, { status: 400 });
    }

    const baseDir = path.join(process.cwd(), '.tmp', 'attachments');
    await mkdir(baseDir, { recursive: true });

    const attachments = [];
    for (const file of files) {
      const safeName = file.name.replace(/[\/:*?"<>|]/g, '_');
      const dir = path.join(baseDir, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      await mkdir(dir, { recursive: true });
      const filePath = path.join(dir, safeName);
      const buffer = Buffer.from(await file.arrayBuffer());
      await writeFile(filePath, buffer);
      attachments.push({ name: file.name, path: filePath, size: file.size });
    }

    return NextResponse.json({ ok: true, attachments });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
