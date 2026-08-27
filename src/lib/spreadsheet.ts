import * as XLSX from 'xlsx';

export type RecipientRow = {
  name: string;
  email: string;
  status?: string;
  time?: string;
  reason?: string;
};

function normalizeKey(key: string) {
  return key.trim().toLowerCase();
}

export function parseRecipientWorkbook(buffer: Buffer): RecipientRow[] {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];

  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  return rows
    .map((row) => {
      const normalized: Record<string, string> = {};
      for (const [key, value] of Object.entries(row)) {
        normalized[normalizeKey(key)] = String(value ?? '').trim();
      }

      return {
        name: normalized.name ?? '',
        email: normalized.email ?? '',
        status: normalized.status ?? '',
        time: normalized.time ?? '',
        reason: normalized.reason ?? '',
      } satisfies RecipientRow;
    })
    .filter((row) => row.name || row.email);
}

export function parseRecipientCsv(text: string): RecipientRow[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map((h) => normalizeKey(h));

  return lines
    .slice(1)
    .map((line) => {
      const values = line.split(',');
      const map = Object.fromEntries(headers.map((h, i) => [h, (values[i] ?? '').trim()]));
      return {
        name: map.name ?? '',
        email: map.email ?? '',
        status: map.status ?? '',
        time: map.time ?? '',
        reason: map.reason ?? '',
      } satisfies RecipientRow;
    })
    .filter((row) => row.name || row.email);
}
