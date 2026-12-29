/** Bytes as the logs and the messages show them: `12 04 00 16`. */
export function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}
