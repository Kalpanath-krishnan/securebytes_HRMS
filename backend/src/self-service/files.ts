export const documentLimit = 512 * 1024;

export function documentMediaType(buffer: Uint8Array): string | undefined {
  if (!buffer.length || buffer.length > documentLimit) return undefined;
  const signature = buffer.subarray(0, 8);
  if (Buffer.from(signature.subarray(0, 5)).equals(Buffer.from('%PDF-'))) return 'application/pdf';
  if (signature.length === 8 &&
    signature.every((byte, index) => byte === [137, 80, 78, 71, 13, 10, 26, 10][index])) return 'image/png';
  if (signature[0] === 255 && signature[1] === 216 && signature[2] === 255 &&
    buffer.at(-2) === 255 && buffer.at(-1) === 217) return 'image/jpeg';
  return undefined;
}

export const documentExtension: Record<string, string> = {
  'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg',
};
