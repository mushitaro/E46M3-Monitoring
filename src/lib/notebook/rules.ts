/**
 * The CO-WORK rules live in the engine (packages/monitoring-engine/src/notebook/rules.ts, GREN BLUE
 * SUITE's request §7.2 item 3). The desk worker still imports them from here; it changes in its own
 * pull request, since workers/** is the owner's to take in (.github/autonomy.json).
 */
export * from '../../../packages/monitoring-engine/src/notebook/rules';
