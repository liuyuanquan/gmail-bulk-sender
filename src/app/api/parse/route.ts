import { NextResponse } from 'next/server';
import { parseRecipientWorkbook, parseRecipientCsv } from '@/lib/spreadsheet';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const text = formData.get('text');

    if (file instanceof File) {
      const arrayBuffer = await file.arrayBuffer();
      const rows = parseRecipientWorkbook(Buffer.from(arrayBuffer));
      return NextResponse.json({ ok: true, rows });
    }

    if (typeof text === 'string') {
      const rows = parseRecipientCsv(text);
      return NextResponse.json({ ok: true, rows });
    }

    return NextResponse.json({ ok: false, error: '未提供 file 或 text' }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
