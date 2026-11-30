/**
 * A chosen SMG II procedure's conditions and steps, as SERVICE draws them (design v20, canvas M6; owner's
 * OK 2026-11-29): under the chosen row, each condition with what the DME says now — standing, the battery,
 * the engine — and one line saying what is left before it can start; on the right, its steps.
 *
 * The three measured conditions are the ones the link measures again right before the start goes
 * (`preflightRun`: the speed, 12 V, the engine as the SGBD wants it). What is shown here is the last
 * measurement, read when the procedure is chosen (`readRunConditions`); it lights nothing and stops
 * nothing. Neutral is the procedure's own sentence (its preconditions say 「ニュートラル」): it is shown,
 * and it is not added to the gate, because nothing on the line measures the gear lever (NO-STOP §2 has
 * no such reason).
 *
 * Pure, so vitest (node) holds it.
 */
import { ENGINE_RUNNING_RPM, MIN_RUN_VOLTAGE, type Motion, type VehicleState } from '@tsunagi/monitoring-engine';
import type { Smg2Procedure } from './smg2Workflows';

/** `met` / `unmet`: measured. `unmeasured`: not read yet (measured when START is pressed). `shown`: said, not measured. */
export type ConditionState = 'met' | 'unmet' | 'unmeasured' | 'shown';

export type Condition =
    | { key: 'stationary'; state: ConditionState; kmh: number | null }
    | { key: 'voltage'; state: ConditionState; volts: number | null }
    | { key: 'engine'; state: ConditionState; wanted: 'run' | 'off'; rpm: number | null }
    | { key: 'neutral'; state: 'shown' };

/** What is left before it can start, in the order a person would do it. */
export type NextStep = 'start' | 'measure' | 'stop' | 'charge' | 'engineOn' | 'engineOff';

const num = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Whether the procedure's own preconditions ask for neutral (shown only). */
export function asksNeutral(p: Pick<Smg2Procedure, 'prereq'>): boolean {
    return p.prereq.some((x) => /ニュートラル/.test(x.ja) || /neutral/i.test(x.en));
}

export function conditionsOf(
    p: Pick<Smg2Procedure, 'engine' | 'prereq'>,
    car: { motion: Motion; vehicle: VehicleState | null },
): { list: Condition[]; next: NextStep } {
    const kmh = num(car.vehicle?.speedKmh);
    const volts = num(car.vehicle?.voltageV);
    const rpm = num(car.vehicle?.rpm);
    const wanted: 'run' | 'off' = p.engine === 'run' ? 'run' : 'off';
    const stationary: ConditionState = car.motion === 'parked' ? 'met' : car.motion === 'moving' ? 'unmet' : 'unmeasured';
    const voltage: ConditionState = volts === null ? 'unmeasured' : volts >= MIN_RUN_VOLTAGE ? 'met' : 'unmet';
    const running = rpm !== null && rpm >= ENGINE_RUNNING_RPM;
    const engine: ConditionState = rpm === null ? 'unmeasured' : (wanted === 'run' ? running : rpm === 0) ? 'met' : 'unmet';
    const list: Condition[] = [
        { key: 'stationary', state: stationary, kmh: stationary === 'unmeasured' ? null : kmh },
        { key: 'voltage', state: voltage, volts },
        { key: 'engine', state: engine, wanted, rpm },
    ];
    if (asksNeutral(p)) list.push({ key: 'neutral', state: 'shown' });
    const next: NextStep =
        stationary === 'unmet'
            ? 'stop'
            : voltage === 'unmet'
              ? 'charge'
              : engine === 'unmet'
                ? wanted === 'run'
                    ? 'engineOn'
                    : 'engineOff'
                : list.some((c) => c.state === 'unmeasured')
                  ? 'measure'
                  : 'start';
    return { list, next };
}

/** What the module is asked to do in the procedure's main step, by its category (and its own name). */
export type WorkVerb = 'bleed' | 'learn' | 'adapt' | 'measure' | 'check' | 'run';

export function workVerb(p: Pick<Smg2Procedure, 'cat' | 'name'>): WorkVerb {
    if (/測定$/.test(p.name.ja)) return 'measure';
    if (/点検$/.test(p.name.ja)) return 'check';
    switch (p.cat) {
        case 'bleed':
            return 'bleed';
        case 'clutch':
        case 'shift':
        case 'sensor':
            return 'learn';
        case 'total':
            return 'adapt';
        default:
            return 'run';
    }
}

export type ProcedureStep =
    | { key: 'measure' }
    | { key: 'engine' }
    | { key: 'prepare' }
    | { key: 'work'; verb: WorkVerb; duration: string | null }
    | { key: 'read' };

/**
 * The steps of a procedure, as the link runs it (lib/procedureRun): the conditions measured, the engine
 * waited for where the SGBD wants it running, the stop sent first where the SGBD asks for it, the module's
 * own work for as long as it says, and its result read.
 */
export function stepsOf(p: Pick<Smg2Procedure, 'engine' | 'needsPrepare' | 'cat' | 'name' | 'durMax'>): ProcedureStep[] {
    return [
        { key: 'measure' },
        ...(p.engine === 'run' ? [{ key: 'engine' } as const] : []),
        ...(p.needsPrepare ? [{ key: 'prepare' } as const] : []),
        { key: 'work', verb: workVerb(p), duration: p.durMax.trim() || null },
        { key: 'read' },
    ];
}

/**
 * Which step is next, before the procedure starts: the conditions while any is unmeasured or unmet
 * (the engine apart, where it has its own step), then the engine, then the start.
 */
export function currentStep(steps: readonly ProcedureStep[], conditions: readonly Condition[]): number {
    const engineStep = steps.some((s) => s.key === 'engine');
    const measured = conditions.every((c) => c.state === 'met' || c.state === 'shown' || (engineStep && c.key === 'engine' && c.state !== 'unmeasured'));
    if (!measured) return 0;
    const engine = conditions.find((c) => c.key === 'engine');
    if (engineStep && engine?.state !== 'met') return steps.findIndex((s) => s.key === 'engine');
    return steps.findIndex((s) => s.key !== 'measure' && s.key !== 'engine');
}
