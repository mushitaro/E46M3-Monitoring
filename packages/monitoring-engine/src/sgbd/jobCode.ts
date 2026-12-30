/**
 * A shipped job's bytecode (`sgbd-results`: base64) as bytes, decoded once: a sampled read runs its job's
 * code on every answer, and decoding it was the largest part of that. The interpreter only reads it.
 */
const decoded = new WeakMap<object, Uint8Array>();

export function jobCode(entry: { code: string }): Uint8Array {
    let bytes = decoded.get(entry);
    if (!bytes) {
        bytes = Uint8Array.from(atob(entry.code), (c) => c.charCodeAt(0));
        decoded.set(entry, bytes);
    }
    return bytes;
}
