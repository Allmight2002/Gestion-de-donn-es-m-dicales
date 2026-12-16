// Validation des fichiers deposes (cahier §4.7, §4.8, §14) — PUR, testable.
// Deux politiques : la fiche patient n'accepte que des images et des PDF (cahier §4.7) ; les
// documents source de la curation acceptent en plus les fichiers Office.
// Images (jpg/jpeg/png/webp) : reencodees a l'upload pour supprimer les metadonnees (EXIF).
// Documents (pdf, doc/docx, xls/xlsx) : envoyes tels quels. Le medecin confirme la
// deidentification dans tous les cas. Validation par EXTENSION (le type MIME des fichiers
// Office est peu fiable cote navigateur).

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 Mo (reencodage)
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024; // 20 Mo (PDF / Office)

const EXT_BY_TYPE: Record<AllowedImageType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type ImageValidation = { ok: true; type: AllowedImageType; ext: string } | { ok: false; error: string };

/** Validateur IMAGE seul (chemin de reencodage) — conserve pour la garde EXIF. */
export function validateImageFile(file: { type: string; size: number }): ImageValidation {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type as AllowedImageType)) {
    return { ok: false, error: 'Format non autorise : jpg, png ou webp uniquement (pas de PDF).' };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: `Image trop volumineuse (max ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} Mo).` };
  }
  const type = file.type as AllowedImageType;
  return { ok: true, type, ext: EXT_BY_TYPE[type] };
}

interface AttachmentFormat {
  mime: string;
  isImage: boolean;
}
/** Catalogue des formats acceptes, par extension (source de verite). */
export const ALLOWED_ATTACHMENT_FORMATS: Record<string, AttachmentFormat> = {
  jpg: { mime: 'image/jpeg', isImage: true },
  jpeg: { mime: 'image/jpeg', isImage: true },
  png: { mime: 'image/png', isImage: true },
  webp: { mime: 'image/webp', isImage: true },
  pdf: { mime: 'application/pdf', isImage: false },
  doc: { mime: 'application/msword', isImage: false },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', isImage: false },
  xls: { mime: 'application/vnd.ms-excel', isImage: false },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', isImage: false },
};
/** Valeur de l'attribut HTML `accept` pour le selecteur de fichier (documents de curation). */
export const ALLOWED_ATTACHMENT_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx';

/** Fiche patient (cahier §4.7) : images et PDF uniquement, jamais d'Office. */
export const PATIENT_ATTACHMENT_EXTS: readonly string[] = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
export const PATIENT_ATTACHMENT_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf';
const PATIENT_FORMAT_ERROR = 'Format non autorise : images (jpg, png, webp) ou PDF uniquement.';

/** Politique de formats : `patient` (images + PDF) ou `curation` (images + PDF + Office). */
export type AttachmentScope = 'patient' | 'curation';

export type AttachmentValidation =
  | { ok: true; ext: string; type: string; isImage: boolean }
  | { ok: false; error: string };

const extOf = (name: string): string => (name.split('.').pop() ?? '').toLowerCase();

/** Validateur par extension selon la politique (`curation` par defaut). Type DECLARE seulement. */
export function validateAttachmentFile(
  file: { name: string; type: string; size: number },
  scope: AttachmentScope = 'curation',
): AttachmentValidation {
  const ext = extOf(file.name);
  const fmt = ALLOWED_ATTACHMENT_FORMATS[ext];
  if (scope === 'patient' && (!fmt || !PATIENT_ATTACHMENT_EXTS.includes(ext))) {
    return { ok: false, error: PATIENT_FORMAT_ERROR };
  }
  if (!fmt) {
    return { ok: false, error: 'Format non autorise : images (jpg, png, webp), PDF ou Office (doc, docx, xls, xlsx).' };
  }
  const max = fmt.isImage ? MAX_IMAGE_BYTES : MAX_DOCUMENT_BYTES;
  if (file.size > max) {
    return { ok: false, error: `Fichier trop volumineux (max ${Math.round(max / 1024 / 1024)} Mo).` };
  }
  return { ok: true, ext, type: fmt.mime, isImage: fmt.isImage };
}

// === Inspection par MAGIC BYTES (cahier §5.3) ================================
// Le type MIME et l'extension declares par le navigateur sont falsifiables (un .exe
// renomme .pdf passe la validation par extension). On lit donc la SIGNATURE reelle des
// premiers octets et on verifie qu'elle correspond au conteneur attendu pour l'extension.
// C'est de la defense en profondeur cote client : ca bloque les fichiers deguises, mais
// ne remplace pas un antivirus serveur (un vrai PDF peut contenir une charge active).
// Limite connue : la signature confirme le CONTENEUR (docx/xlsx = ZIP, doc/xls = OLE),
// pas le sous-type Office exact.
export type Container = 'pdf' | 'png' | 'jpg' | 'webp' | 'zip' | 'ole';

const EXPECTED_CONTAINER: Record<string, Container> = {
  jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp', pdf: 'pdf',
  docx: 'zip', xlsx: 'zip', doc: 'ole', xls: 'ole',
};

/** Conteneur reel deduit des premiers octets (magic bytes). PUR. null si inconnu. */
export function detectContainer(h: Uint8Array): Container | null {
  const at = (off: number, sig: number[]) => sig.every((b, i) => h[off + i] === b);
  if (at(0, [0x25, 0x50, 0x44, 0x46])) return 'pdf';                 // %PDF
  if (at(0, [0x89, 0x50, 0x4e, 0x47])) return 'png';                 // .PNG
  if (at(0, [0xff, 0xd8, 0xff])) return 'jpg';                       // JPEG (SOI)
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'webp'; // RIFF....WEBP
  if (at(0, [0x50, 0x4b])) return 'zip';                             // PK.. (docx/xlsx)
  if (at(0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole'; // doc/xls anciens
  return null;
}

export type FileInspection =
  | { ok: true; ext: string; type: string; isImage: boolean; detectedContainer: Container }
  | { ok: false; error: string };

/** Coherence extension <-> signature reelle. PUR (testable sans objet File). */
export function inspectHeader(
  meta: { name: string; size: number },
  header: Uint8Array,
  scope: AttachmentScope = 'curation',
): FileInspection {
  const base = validateAttachmentFile({ name: meta.name, type: '', size: meta.size }, scope);
  if (!base.ok) return base;
  const expected = EXPECTED_CONTAINER[base.ext];
  const detected = detectContainer(header);
  if (detected !== expected) {
    return {
      ok: false,
      error:
        `Le contenu ne correspond pas a l'extension .${base.ext} ` +
        `(signature reelle : ${detected ?? 'inconnue'}). Fichier refuse par securite.`,
    };
  }
  return { ok: true, ext: base.ext, type: base.type, isImage: base.isImage, detectedContainer: detected };
}

/** Lit l'entete du fichier (16 octets) et verifie la signature. Navigateur. */
export async function inspectFile(file: File, scope: AttachmentScope = 'curation'): Promise<FileInspection> {
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  return inspectHeader({ name: file.name, size: file.size }, header, scope);
}

// === Dimensions des images (L40, audit du 2026-08-18, priorite 3) ==========================
// `MAX_IMAGE_BYTES` borne le POIDS du fichier, pas ce qu'il coute une fois decode : une image
// tres compressible (un PNG uni de 20 000 x 20 000 tient en quelques dizaines de Ko) occupe
// 1,6 Go en memoire au decodage (4 octets par pixel). Le navigateur decode l'image deux fois
// cote client : pour l'apercu (`<img>`) et pour le reencodage qui retire l'EXIF (canvas). Les
// dimensions sont donc lues dans l'EN-TETE du fichier, sans le decoder, et refusees avant.
//
// Plafonds : 50 megapixels couvrent les modes haute resolution des telephones courants
// (8 160 x 6 120 = 49,9 Mpx) ; 16 384 px par cote est la limite de largeur d'un canvas dans
// les principaux navigateurs. Au pire, une image admise coute environ 200 Mo decodee.
export const MAX_IMAGE_PIXELS = 50_000_000;
export const MAX_IMAGE_SIDE = 16_384;
/**
 * Octets lus pour trouver les dimensions. PNG et WebP les portent dans les 30 premiers octets ;
 * un JPEG peut placer avant elles des segments EXIF/ICC de 64 Ko chacun. Au-dela, les
 * dimensions restent inconnues et le controle se fait apres decodage (`validateImageDimensions`).
 */
export const IMAGE_HEADER_BYTES = 256 * 1024;

export interface ImageDimensions {
  width: number;
  height: number;
}

const u16be = (h: Uint8Array, o: number) => (h[o] << 8) | h[o + 1];
const u32be = (h: Uint8Array, o: number) => ((h[o] << 24) >>> 0) + (h[o + 1] << 16) + (h[o + 2] << 8) + h[o + 3];
const u24le = (h: Uint8Array, o: number) => h[o] | (h[o + 1] << 8) | (h[o + 2] << 16);

/** PNG : le premier bloc est IHDR (largeur puis hauteur, 32 bits gros-boutiste). */
function pngDimensions(h: Uint8Array): ImageDimensions | null {
  if (h.length < 24) return null;
  const ihdr = h[12] === 0x49 && h[13] === 0x48 && h[14] === 0x44 && h[15] === 0x52;
  return ihdr ? { width: u32be(h, 16), height: u32be(h, 20) } : null;
}

/** WebP : trois variantes de premier bloc (avec perte, sans perte, etendue). */
function webpDimensions(h: Uint8Array): ImageDimensions | null {
  if (h.length < 30) return null;
  const chunk = String.fromCharCode(h[12], h[13], h[14], h[15]);
  if (chunk === 'VP8 ') {
    // Trame cle : signature 9d 01 2a, puis largeur et hauteur sur 14 bits petit-boutiste.
    if (h[23] !== 0x9d || h[24] !== 0x01 || h[25] !== 0x2a) return null;
    return { width: (h[26] | (h[27] << 8)) & 0x3fff, height: (h[28] | (h[29] << 8)) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    if (h[20] !== 0x2f) return null;
    const [b0, b1, b2, b3] = [h[21], h[22], h[23], h[24]];
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
    };
  }
  if (chunk === 'VP8X') return { width: 1 + u24le(h, 24), height: 1 + u24le(h, 27) };
  return null;
}

/**
 * JPEG : parcourt les segments jusqu'au premier SOF (debut de trame), qui porte hauteur puis
 * largeur. Les marqueurs C4 (Huffman), C8 (reserve) et CC (arithmetique) ne sont pas des SOF.
 */
function jpegDimensions(h: Uint8Array): ImageDimensions | null {
  let offset = 2;
  while (offset + 9 < h.length) {
    if (h[offset] !== 0xff) return null;
    const marker = h[offset + 1];
    // Octets de remplissage 0xFF entre deux segments.
    if (marker === 0xff) { offset += 1; continue; }
    // Marqueurs sans longueur : RST0-RST7, TEM.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { offset += 2; continue; }
    // Debut des donnees compressees ou fin d'image sans SOF : dimensions introuvables.
    if (marker === 0xda || marker === 0xd9) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) return { width: u16be(h, offset + 7), height: u16be(h, offset + 5) };
    const length = u16be(h, offset + 2);
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

/** Octets d'un blob ; `FileReader` en repli pour les environnements sans `Blob.arrayBuffer`. */
async function readBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Lecture du fichier impossible'));
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Dimensions declarees par l'en-tete d'une image, SANS la decoder. PUR.
 * `null` quand le format n'est pas une image reconnue ou que l'en-tete lu ne les contient pas.
 */
export function readImageDimensions(header: Uint8Array): ImageDimensions | null {
  switch (detectContainer(header)) {
    case 'png': return pngDimensions(header);
    case 'webp': return webpDimensions(header);
    case 'jpg': return jpegDimensions(header);
    default: return null;
  }
}

export type DimensionValidation = { ok: true } | { ok: false; error: string };

/** Plafonds de L40 appliques a des dimensions connues. PUR. */
export function validateImageDimensions(dimensions: ImageDimensions): DimensionValidation {
  const { width, height } = dimensions;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { ok: false, error: 'Image illisible : dimensions invalides. Fichier refuse par securite.' };
  }
  if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE || width * height > MAX_IMAGE_PIXELS) {
    return {
      ok: false,
      error:
        `Image trop grande (${width} x ${height} pixels ; max ${MAX_IMAGE_SIDE} pixels par cote et `
        + `${MAX_IMAGE_PIXELS / 1_000_000} megapixels). Reduisez la resolution avant l'envoi.`,
    };
  }
  return { ok: true };
}

/**
 * Controle des dimensions par l'en-tete, AVANT tout decodage. Navigateur.
 * Des dimensions introuvables ne refusent pas le fichier : le reencodage les verifie apres
 * decodage (`validateImageDimensions` sur le bitmap), ce qui reste le second filet.
 */
export async function inspectImageDimensions(file: Blob): Promise<DimensionValidation> {
  const header = await readBytes(file.slice(0, IMAGE_HEADER_BYTES));
  const dimensions = readImageDimensions(header);
  return dimensions ? validateImageDimensions(dimensions) : { ok: true };
}

/** SHA-256 (hex) d'un blob — empreinte d'integrite de l'objet stocke. */
export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
