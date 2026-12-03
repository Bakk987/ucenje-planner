import { checkFiles, fileKind, formatBytes, mergePicked, mimeForUpload, type PickedFile } from '@/lib/files';

const limits = { maxFiles: 2, maxFileBytes: 1000, maxTotalBytes: 1500 };
const f = (name: string, size: number | null, mimeType: string | null = null): PickedFile => ({ key: name, uri: `file:///${name}`, name, size, mimeType });

describe('fileKind', () => {
  it('uses extension first, then MIME type', () => {
    expect(fileKind('a.PDF', null)).toBe('pdf');
    expect(fileKind('slides.pptx', null)).toBe('pptx');
    expect(fileKind('IMG_0001', 'image/jpeg')).toBe('image');
    expect(fileKind('notes.txt', 'text/plain')).toBeNull();
  });
});

describe('checkFiles', () => {
  it('keeps invalid files in the list with a reason instead of dropping them', () => {
    const { checks } = checkFiles([f('a.pdf', 100), f('b.doc', 100), f('c.heic', 100), f('d.png', 0)], limits);
    expect(checks.map((c) => c.error === null)).toEqual([true, false, false, false]);
    expect(checks[1].error).toMatch(/docx/);
    expect(checks[2].error).toMatch(/HEIC/);
    expect(checks[3].error).toMatch(/prazna/);
  });

  it('enforces per-file size, file count and total size', () => {
    expect(checkFiles([f('big.pdf', 5000)], limits).checks[0].error).toMatch(/Prevelika/);
    const many = checkFiles([f('1.pdf', 10), f('2.pdf', 10), f('3.pdf', 10)], limits);
    expect(many.checks[2].error).toMatch(/Najviše 2/);
    expect(checkFiles([f('1.pdf', 900), f('2.pdf', 900)], limits).totalError).toMatch(/prelazi/);
  });

  it('accepts files of unknown size (server validates them)', () => {
    expect(checkFiles([f('x.pdf', null)], limits).checks[0].error).toBeNull();
  });
});

describe('helpers', () => {
  it('formats sizes in local style', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1,5 MB');
    expect(formatBytes(null)).toBe('nepoznata veličina');
  });
  it('does not add the same file twice', () => {
    expect(mergePicked([f('a.pdf', 1)], [f('a.pdf', 1), f('b.pdf', 2)]).map((x) => x.name)).toEqual(['a.pdf', 'b.pdf']);
  });
  it('sends a correct MIME type even if the picker gave none', () => {
    expect(mimeForUpload(f('x.docx', 1, 'application/octet-stream'), 'docx')).toContain('wordprocessingml');
    expect(mimeForUpload(f('x.png', 1), 'image')).toBe('image/png');
  });
});
