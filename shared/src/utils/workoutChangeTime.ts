/**
 * Changeover time of a finished workout: how long passed between the last set
 * of one exercise and the first set of the next (unloading a bar, walking to
 * another station, waiting for a machine). Worked out from the timestamps the
 * sets already carry, so nothing extra is logged.
 *
 * Sets are read in the order they were finished, not in plan order, so a
 * workout done out of order still gives the changes that really happened.
 * Moving between two exercises of one superset is rest, not a change.
 */

/** A gap longer than this is a set ticked later or edited, not a changeover. */
export const WORKOUT_CHANGE_MAX_GAP_SECONDS = 60 * 60;

export interface WorkoutChangeSetInput {
  completed_at?: string | Date | null;
  started_at?: string | Date | null;
  /** Seconds the set took, used for its start when `started_at` is missing. */
  duration?: number | null;
  /** Planned rest after the set, in seconds. */
  rest_time?: number | null;
}

export interface WorkoutChangeExerciseInput {
  /** Stable id of the exercise within the session. */
  key: string;
  name: string;
  superset_group?: number | null;
  sets: WorkoutChangeSetInput[];
}

export interface WorkoutChange {
  fromKey: string;
  fromName: string;
  toKey: string;
  toName: string;
  /** Seconds from the end of the last set to the start of the next exercise. */
  seconds: number;
  /** Rest planned after the last set of the exercise being left. */
  plannedRestSeconds: number;
  /**
   * False when the next exercise's first set has no start time: the gap then
   * runs to the end of that set and so includes doing it.
   */
  exact: boolean;
}

export interface WorkoutChangeTime {
  changes: WorkoutChange[];
  totalChangeSeconds: number;
  /** Gaps between sets of one exercise, or within one superset. */
  restSeconds: number;
  /** Time spent doing sets; null when no set has a known start. */
  workSeconds: number | null;
}

interface TimedSet {
  exercise: WorkoutChangeExerciseInput;
  endMs: number;
  startMs: number | null;
  plannedRestSeconds: number;
}

function toMs(value: string | Date | null | undefined): number | null {
  if (value == null) return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function timedSets(exercises: WorkoutChangeExerciseInput[]): TimedSet[] {
  const timed: TimedSet[] = [];
  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      const endMs = toMs(set.completed_at);
      if (endMs == null) continue;
      let startMs = toMs(set.started_at);
      if (startMs == null && set.duration != null && set.duration > 0) {
        startMs = endMs - set.duration * 1000;
      }
      // A start after the end is a bad clock or an edit; treat it as unknown.
      if (startMs != null && startMs > endMs) startMs = null;
      timed.push({
        exercise,
        endMs,
        startMs,
        plannedRestSeconds:
          set.rest_time != null && set.rest_time > 0 ? set.rest_time : 0,
      });
    }
  }
  // Array.prototype.sort is stable, so sets finished in the same instant keep
  // their plan order.
  return timed.sort((a, b) => a.endMs - b.endMs);
}

function sameSuperset(
  a: WorkoutChangeExerciseInput,
  b: WorkoutChangeExerciseInput
): boolean {
  return a.superset_group != null && a.superset_group === b.superset_group;
}

/**
 * Null when the session has no change to report: fewer than two exercises
 * with finished, timestamped sets.
 */
export function computeWorkoutChangeTime(
  exercises: WorkoutChangeExerciseInput[]
): WorkoutChangeTime | null {
  const sets = timedSets(exercises);
  const changes: WorkoutChange[] = [];
  let restSeconds = 0;
  let workMs = 0;
  let hasWork = false;

  for (let i = 0; i < sets.length; i++) {
    const current = sets[i]!;
    if (current.startMs != null) {
      workMs += current.endMs - current.startMs;
      hasWork = true;
    }
    if (i === 0) continue;
    const previous = sets[i - 1]!;
    const gapSeconds = Math.max(
      0,
      Math.round(((current.startMs ?? current.endMs) - previous.endMs) / 1000)
    );
    if (gapSeconds > WORKOUT_CHANGE_MAX_GAP_SECONDS) continue;
    if (
      current.exercise.key === previous.exercise.key ||
      sameSuperset(current.exercise, previous.exercise)
    ) {
      restSeconds += gapSeconds;
      continue;
    }
    changes.push({
      fromKey: previous.exercise.key,
      fromName: previous.exercise.name,
      toKey: current.exercise.key,
      toName: current.exercise.name,
      seconds: gapSeconds,
      plannedRestSeconds: previous.plannedRestSeconds,
      exact: current.startMs != null,
    });
  }

  if (changes.length === 0) return null;
  return {
    changes,
    totalChangeSeconds: changes.reduce((sum, c) => sum + c.seconds, 0),
    restSeconds,
    workSeconds: hasWork ? Math.round(workMs / 1000) : null,
  };
}
