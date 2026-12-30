export type MakeUpTask = {
  title: string;
  notes: string;
  tags: string[];
  priority: number;
  progressTotal: number;
  progressUnit: string;
  steps: string[];
  /** It had dates where it came from, so it asks for its own. */
  dated: boolean;
};
/** A project's make-up in full: what a saved one holds, and what travels in a link. */
export type MakeUp = { name: string; color: string; mark: string; tasks: MakeUpTask[] };
export const LIMITS: {
  name: number;
  tasks: number;
  title: number;
  notes: number;
  steps: number;
  tags: number;
  tag: number;
  amount: number;
  unit: number;
};
export function cleanMakeUp(value: unknown): MakeUp;
