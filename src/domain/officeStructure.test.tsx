// @vitest-environment jsdom
// L44 — structure OOXML des docx/xlsx. « PK » suffisait a reconnaitre un conteneur ZIP : une
// archive quelconque renommee .docx passait le controle client. On lit desormais le repertoire
// central de l'archive et on exige `[Content_Types].xml` plus `word/` ou `xl/`.
// Donnees : un docx genere par pandoc a partir d'un texte fictif, le classeur d'exemple du
// depot et des archives fabriquees ici. Aucune donnee reelle.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  OOXML_CONTENT_TYPES,
  ZIP_TAIL_BYTES,
  hasOoxmlStructure,
  inspectFile,
  inspectOoxmlStructure,
  locateZipDirectory,
  readZipEntryNames,
} from './imageUpload';

const fixture = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)));
const REAL_DOCX = fixture('../test/fixtures/office/compte-rendu-fictif.docx');
const REAL_XLSX = fixture('../../docs/exemple-import-neurochirurgie.xlsx');

const le16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
const le32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const le64 = (n: number) => [...le32(n % 0x1_0000_0000), ...le32(Math.floor(n / 0x1_0000_0000))];
const ascii = (text: string) => [...new TextEncoder().encode(text)];

/** Archive ZIP minimale (entrees vides, stockees), ecrite a la main. */
function zip(names: string[], options: { comment?: string; zip64?: boolean; prefix?: number[] } = {}): Uint8Array<ArrayBuffer> {
  const out: number[] = [...(options.prefix ?? [])];
  const offsets: number[] = [];
  for (const name of names) {
    offsets.push(out.length);
    out.push(...le32(0x04034b50), ...le16(20), ...le16(0), ...le16(0), ...le32(0), ...le32(0), ...le32(0), ...le32(0),
      ...le16(ascii(name).length), ...le16(0), ...ascii(name));
  }
  const directoryOffset = out.length;
  names.forEach((name, i) => {
    out.push(...le32(0x02014b50), ...le16(20), ...le16(20), ...le16(0), ...le16(0), ...le32(0), ...le32(0), ...le32(0),
      ...le32(0), ...le16(ascii(name).length), ...le16(0), ...le16(0), ...le16(0), ...le16(0), ...le32(0),
      ...le32(offsets[i]), ...ascii(name));
  });
  const directorySize = out.length - directoryOffset;
  if (options.zip64) {
    const recordOffset = out.length;
    out.push(...le32(0x06064b50), ...le64(44), ...le16(45), ...le16(45), ...le32(0), ...le32(0),
      ...le64(names.length), ...le64(names.length), ...le64(directorySize), ...le64(directoryOffset));
    out.push(...le32(0x07064b50), ...le32(0), ...le64(recordOffset), ...le32(1));
  }
  const comment = ascii(options.comment ?? '');
  out.push(...le32(0x06054b50), ...le16(0), ...le16(0),
    ...le16(options.zip64 ? 0xffff : names.length), ...le16(options.zip64 ? 0xffff : names.length),
    ...le32(options.zip64 ? 0xffffffff : directorySize), ...le32(options.zip64 ? 0xffffffff : directoryOffset),
    ...le16(comment.length), ...comment);
  return new Uint8Array(out);
}

const DOCX_NAMES = [OOXML_CONTENT_TYPES, '_rels/.rels', 'word/document.xml'];
const XLSX_NAMES = [OOXML_CONTENT_TYPES, '_rels/.rels', 'xl/workbook.xml'];
const file = (bytes: Uint8Array<ArrayBuffer>, name: string) => new File([bytes], name);

describe('inspectFile — structure OOXML (L44)', () => {
  test('un vrai docx et un vrai xlsx passent', async () => {
    expect(await inspectFile(file(REAL_DOCX, 'compte-rendu.docx'))).toMatchObject({ ok: true, ext: 'docx' });
    expect(await inspectFile(file(REAL_XLSX, 'classeur.xlsx'))).toMatchObject({ ok: true, ext: 'xlsx' });
  });

  test('une archive ZIP quelconque renommee .docx ou .xlsx est refusee', async () => {
    const archive = zip(['photo.jpg', 'notes.txt']);
    const docx = await inspectFile(file(archive, 'rapport.docx'));
    expect(docx).toEqual({ ok: false, error: expect.stringMatching(/structure d'un document Word/) });
    expect(await inspectFile(file(archive, 'classeur.xlsx'))).toMatchObject({ ok: false });
  });

  test('un docx renomme .xlsx (et inversement) est refuse', async () => {
    expect(await inspectFile(file(REAL_DOCX, 'classeur.xlsx'))).toMatchObject({ ok: false });
    expect(await inspectFile(file(REAL_XLSX, 'rapport.docx'))).toMatchObject({ ok: false });
  });

  test('le message ne presente pas le controle comme une garantie de surete', async () => {
    const result = await inspectFile(file(zip(['a.txt']), 'rapport.docx'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).not.toMatch(/sur|securis|sain/i);
  });

  test('doc/xls (conteneur OLE) continuent de passer comme avant', async () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(504).fill(0)]);
    expect(await inspectFile(file(ole, 'ancien.doc'))).toMatchObject({ ok: true, ext: 'doc' });
    expect(await inspectFile(file(ole, 'ancien.xls'))).toMatchObject({ ok: true, ext: 'xls' });
  });

  test('la fiche patient refuse toujours les fichiers Office, avant toute lecture d\'archive', async () => {
    expect(await inspectFile(file(REAL_DOCX, 'rapport.docx'), 'patient')).toMatchObject({ ok: false });
  });
});

describe('lecture du repertoire central', () => {
  test('ZIP64 : le repertoire decrit par l\'enregistrement ZIP64 est lu', async () => {
    expect(await inspectOoxmlStructure(new Blob([zip(DOCX_NAMES, { zip64: true })]), 'docx')).toEqual({ ok: true });
    expect(await inspectOoxmlStructure(new Blob([zip(['a.txt'], { zip64: true })]), 'docx')).toMatchObject({ ok: false });
  });

  test('une fausse fin d\'archive cachee dans le commentaire est ignoree', () => {
    const fake = String.fromCharCode(0x50, 0x4b, 0x05, 0x06) + 'x'.repeat(30);
    const bytes = zip(XLSX_NAMES, { comment: fake });
    const location = locateZipDirectory(bytes, 0, bytes.length);
    expect(location).toMatchObject({ kind: 'directory' });
    if (location?.kind !== 'directory') return;
    expect(readZipEntryNames(bytes.subarray(location.offset, location.offset + location.size))).toEqual(XLSX_NAMES);
  });

  test('archive tronquee ou repertoire hors du fichier : refuse', async () => {
    const bytes = zip(DOCX_NAMES);
    expect(await inspectOoxmlStructure(new Blob([bytes.subarray(0, bytes.length - 5)]), 'docx')).toMatchObject({ ok: false });
    const outside = zip(DOCX_NAMES, { prefix: [] });
    outside[outside.length - 6] = 0xff; // decalage du repertoire au-dela de la fin d'archive
    expect(await inspectOoxmlStructure(new Blob([outside]), 'docx')).toMatchObject({ ok: false });
  });

  test('repertoire mal forme : null plutot qu\'une lecture hors bornes', () => {
    expect(readZipEntryNames(new Uint8Array([0x50, 0x4b, 0x01, 0x02, 0, 0]))).toBeNull();
    expect(readZipEntryNames(new Uint8Array(0))).toEqual([]);
  });

  test('presence des entrees attendues', () => {
    expect(hasOoxmlStructure(DOCX_NAMES, 'docx')).toBe(true);
    expect(hasOoxmlStructure(XLSX_NAMES, 'xlsx')).toBe(true);
    expect(hasOoxmlStructure(['word/document.xml'], 'docx')).toBe(false);
    expect(hasOoxmlStructure([OOXML_CONTENT_TYPES], 'docx')).toBe(false);
    expect(hasOoxmlStructure(['sub/[Content_Types].xml', 'word/document.xml'], 'docx')).toBe(false);
    expect(hasOoxmlStructure(DOCX_NAMES, 'pdf')).toBe(false);
  });

  test('ne lit que la fin de l\'archive puis son repertoire, jamais le fichier entier', async () => {
    const big = new Blob([new Uint8Array(ZIP_TAIL_BYTES * 3), zip(DOCX_NAMES).subarray(0)]);
    // Archive precedee de donnees : le repertoire est decale, mais la lecture doit rester bornee.
    const reads: number[] = [];
    const spy = {
      size: big.size,
      slice: (start: number, end: number) => { reads.push(end - start); return big.slice(start, end); },
    } as unknown as Blob;
    await inspectOoxmlStructure(spy, 'docx');
    expect(Math.max(...reads)).toBeLessThanOrEqual(ZIP_TAIL_BYTES);
  });
});
