/**
 * Headers are ASCII-only, so a raw Arabic file name makes Node refuse the
 * whole response. RFC 5987's `filename*` carries the real name; the plain
 * `filename` is the fallback for clients that ignore it.
 */
export function attachmentDisposition(fileName: string, fallback: string): string {
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
