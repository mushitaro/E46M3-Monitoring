/**
 * The >_ log's lines in the reader's words (canvas N4): 「monitoring_faults を呼んだ（SMG II）」,
 * 「SMG II · 故障を読む（FS_LESEN）」, 「受 SMG II · 42 バイト」, 「SMG II · 故障 2 件を解読」.
 *
 * The link writes its lines in one language for the record (the exported log keeps them as written); the
 * screen says the common shapes in Japanese, with the module's name. A line of another shape is shown as
 * the link wrote it. Pure: the lines go in in time order, so a send or an answer is said with the module
 * the link last opened.
 */
import type { LogLine } from './logView';

/** What a job does, in a few words, for the jobs the log names most. Others are said by their name only. */
const JOB_JA: Readonly<Record<string, string>> = {
    IDENT: '識別を読む',
    FS_LESEN: '故障を読む',
    FS_LESEN_DETAIL: '故障の詳しくを読む',
    FS_LOESCHEN: '故障を消す',
    IS_LESEN: '故障を読む',
    STATUS_LESEN: '状態を読む',
};

/** A refusal's stop in a few words (engine stopReasons, said short for the log on the head unit). */
const STOP_SHORT_JA: Readonly<Record<string, string>> = {
    S1: '走っている（停車を測れない）',
    S2: '電圧かエンジンの状態が違う',
    S3: '読み返して「いいよ」の前',
    S4: '電文が一致しない',
    S5: '別のモジュールが付いている',
    S6: '運営者の表で出さない',
    S7: '一つ動いている間',
};

const OUTCOME_JA: Readonly<Record<string, string>> = { answered: '解読', refused: '断られた', silent: '答えなし' };

/**
 * Each line's words, by its place in `lines`. `nameOf` gives a module's short name by its id (smg2 →
 * SMG II); an id it does not know is said as it is.
 */
export function logWords(lines: readonly LogLine[], lang: 'ja' | 'en', nameOf: (id: string) => string | null): string[] {
    if (lang !== 'ja') return lines.map((l) => l.text);
    const name = (id: string) => nameOf(id) ?? id;
    let opened: string | null = null;
    return lines.map((l) => {
        const text = l.text;
        let m: RegExpMatchArray | null;
        if (l.kind === 'refused') {
            const stop = l.stop ?? '';
            const why = stop === 'S1' && typeof l.kmh === 'number' ? `走っています（${l.kmh} km/h）` : (STOP_SHORT_JA[stop] ?? '');
            return `${stop} ${why} · 送っていない`;
        }
        if (l.kind === 'ai') {
            if ((m = text.match(/^(monitoring_\w+)(?: \(([^)]*)\))?(.*)$/))) {
                const args = m[2] ? m[2].split(', ').map((a) => nameOf(a) ?? a).join('・') : null;
                const rest = m[3]
                    .replace(/^ — not started(?: \[(\w+)\])?: /, (_, stop?: string) => ` · 始めなかった${stop ? ` ${stop}` : ''}：`)
                    .replace(/^ — refused: /, ' · 断られた：');
                return `${m[1]} を呼んだ${args ? `（${args}）` : ''}${rest}`;
            }
            return text;
        }
        if ((m = text.match(/^PRACTICE mode — no vehicle attached\. Values are synthetic\. Module (\w+) at (0x[0-9A-Fa-f]+)\.$/))) {
            opened = m[1];
            return `練習：車はつながっていない。値は模擬。${name(m[1])}（${m[2]}）`;
        }
        if ((m = text.match(/^Connected over (.+) at 9600 8E1\. Module (\w+) at (0x[0-9A-Fa-f]+)\.$/))) {
            opened = m[2];
            return `${m[1]} でつないだ。${name(m[2])}（${m[3]}）`;
        }
        if (text === 'Disconnected.') {
            opened = null;
            return '切断した';
        }
        if ((m = text.match(/^FS_LESEN \((\w+)'s own job\): (\w+), (\d+) entr(?:y|ies)(.*)$/))) {
            opened = m[1];
            const how = OUTCOME_JA[m[2]] ?? m[2];
            return `${name(m[1])} · 故障 ${m[3]} 件を${how}（FS_LESEN）${m[4].replace(/^ — /, ' · ')}`;
        }
        const who = opened ? `${name(opened)} · ` : '';
        if (l.kind === 'tx' && (m = text.match(/^(\w+) (‹[^›]+›) \(\1 \(SGBD telegram\)\)$/))) {
            const what = JOB_JA[m[1]];
            return `${who}${what ? `${what}（${m[1]}）` : m[1]} ${m[2]}`;
        }
        if (l.kind === 'rx' && (m = text.match(/^‹(\d+) バイト›$/))) return `${who}${m[1]} バイト`;
        if (l.kind === 'rx' && (m = text.match(/^(\d+) bytes?$/))) return `${who}${m[1]} バイト`;
        // A job with its part (an actuation): 「SMG II · STEUERN_STELLGLIED（HYDROPUMPE） ‹7 バイト›」.
        if (l.kind === 'tx' && (m = text.match(/^(\w+)\(([^)]*)\): (‹[^›]+›)$/))) return `${who}${m[1]}（${m[2]}） ${m[3]}`;
        // Which module is at an address, asked before a job goes there (engine variants).
        if (l.kind === 'tx' && (m = text.match(/^IDENT (‹[^›]+›) \(which module is at (0x[0-9A-Fa-f]+), chosen by (\w+)\)$/))) return `${m[2]} の名乗りを読む ${m[1]}`;
        if (l.kind === 'rx' && (m = text.match(/^(0x[0-9A-Fa-f]+) is (\S+) → (\w+)$/))) return `${m[1]} は ${m[2]}（${name(m[3])}）`;
        // The measures right before a job goes (session preflight).
        if (text === 'Speed preflight (DME block 19)') return '車速を測る（DME）';
        if ((m = text.match(/^speed (\S+) km\/h, CAN (\S+) km\/h → (\w+)$/))) return `車速 ${m[1]} km/h · ${m[3] === 'parked' ? '停車' : m[3] === 'moving' ? '走行中' : m[3]}`;
        if (text === 'Battery and engine preflight (DME block 3)') return '電圧とエンジンを測る（DME）';
        if ((m = text.match(/^battery (\S+) V, engine (\S+) rpm$/))) return `電圧 ${m[1]} V · エンジン ${m[2]} rpm`;
        return text;
    });
}
