import type { ItemKind, SourceFile, SourceRef } from '@shared/guide';

export function formatSourceRef(ref: SourceRef, sources: SourceFile[]): string {
  const name = sources.find((s) => s.id === ref.fileId)?.name ?? 'nepoznat izvor';
  if (ref.number === null) return name;
  switch (ref.kind) {
    case 'page':
      return `${name}, str. ${ref.number}`;
    case 'slide':
      return `${name}, slajd ${ref.number}`;
    case 'paragraph':
      return `${name}, odlomak ${ref.number}`;
    default:
      return name;
  }
}

/** Groups references to the same file: "skripta.pdf, str. 3, 5, 9". */
export function formatSourceRefs(refs: SourceRef[], sources: SourceFile[]): string {
  const byFile = new Map<string, SourceRef[]>();
  for (const r of refs) byFile.set(r.fileId, [...(byFile.get(r.fileId) ?? []), r]);
  return [...byFile.entries()]
    .map(([fileId, rs]) => {
      const numbered = rs.filter((r) => r.number !== null).sort((a, b) => a.number! - b.number!);
      if (numbered.length === 0) return formatSourceRef({ fileId, kind: 'unknown', number: null }, sources);
      const head = formatSourceRef(numbered[0], sources);
      const rest = [...new Set(numbered.slice(1).map((r) => r.number))].filter((n) => n !== numbered[0].number);
      return rest.length ? `${head}, ${rest.join(', ')}` : head;
    })
    .join('; ');
}

export const KIND_LABELS: Record<ItemKind, string> = {
  concept: 'Pojam',
  definition: 'Definicija',
  formula: 'Formula',
  fact: 'Činjenica',
  example: 'Primjer',
  process: 'Postupak',
};

export const IMPORTANCE_LABELS = { core: 'Ključno', important: 'Važno', extra: 'Dodatno' } as const;

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}.`;
}

export const COVERAGE_DISCLAIMER =
  'Vodič je procjena na osnovu materijala koje si učitao/la. Ne garantuje određenu ocjenu – nastavnik može tražiti i gradivo koje nije u materijalima.';
