/**
 * Whether what the journal was given is on this device yet.
 *
 * MEMORY's journal writes each read as it happens and is quiet when it cannot (journalStore), so
 * "nothing is lost if this page goes" is true only once every write has committed. This remembers
 * the ones still on their way and whether one failed, for whoever is about to leave the page.
 */
export const WRITTEN_WAIT_MS = 2000;

export function journalWrites() {
    const pending = new Set<Promise<unknown>>();
    let failed = false;
    return {
        /** A write as it starts: its key once committed, null when it could not be written. */
        track(write: Promise<number | null>): void {
            const settled = write.then(
                (seq) => {
                    if (seq === null) failed = true;
                },
                () => {
                    failed = true;
                },
            );
            pending.add(settled);
            void settled.then(() => pending.delete(settled));
        },
        /** True once every write so far has committed; false when one failed, or is not done in time. */
        async written(waitMs = WRITTEN_WAIT_MS): Promise<boolean> {
            if (pending.size > 0) {
                let timer: ReturnType<typeof setTimeout> | undefined;
                const late = new Promise<false>((resolve) => {
                    timer = setTimeout(() => resolve(false), waitMs);
                });
                const done = await Promise.race([Promise.all([...pending]).then(() => true as const), late]);
                clearTimeout(timer);
                if (!done) return false;
            }
            return !failed;
        },
    };
}
