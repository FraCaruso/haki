import {
  computeWorkoutChangeTime,
  WORKOUT_CHANGE_MAX_GAP_SECONDS,
  type WorkoutChangeExerciseInput,
} from '@workspace/shared';

const at = (minutes: number, seconds = 0) =>
  new Date(Date.UTC(2026, 11, 21, 18, minutes, seconds)).toISOString();

const exercise = (
  key: string,
  sets: WorkoutChangeExerciseInput['sets'],
  superset_group: number | null = null
): WorkoutChangeExerciseInput => ({ key, name: key, superset_group, sets });

describe('computeWorkoutChangeTime', () => {
  it('returns null for a single exercise', () => {
    expect(
      computeWorkoutChangeTime([
        exercise('bench', [
          { started_at: at(0), completed_at: at(1) },
          { started_at: at(2, 30), completed_at: at(3, 30) },
        ]),
      ])
    ).toBeNull();
  });

  it('returns null when no set has a timestamp', () => {
    expect(
      computeWorkoutChangeTime([
        exercise('bench', [{ completed_at: null }]),
        exercise('squat', [{ completed_at: null }]),
      ])
    ).toBeNull();
  });

  it('measures the gap from the last set of one exercise to the first of the next', () => {
    const result = computeWorkoutChangeTime([
      exercise('bench', [
        { started_at: at(0), completed_at: at(1), rest_time: 90 },
        { started_at: at(2, 30), completed_at: at(3, 30), rest_time: 90 },
      ]),
      exercise('squat', [{ started_at: at(8), completed_at: at(9) }]),
    ]);
    expect(result).toEqual({
      changes: [
        {
          fromKey: 'bench',
          fromName: 'bench',
          toKey: 'squat',
          toName: 'squat',
          seconds: 270,
          plannedRestSeconds: 90,
          exact: true,
        },
      ],
      totalChangeSeconds: 270,
      restSeconds: 90,
      workSeconds: 180,
    });
  });

  it('marks a change as approximate when the next set has no start time', () => {
    const result = computeWorkoutChangeTime([
      exercise('bench', [{ completed_at: at(1) }]),
      exercise('squat', [{ completed_at: at(5) }]),
    ]);
    expect(result?.changes[0]).toMatchObject({ seconds: 240, exact: false });
    expect(result?.workSeconds).toBeNull();
  });

  it('uses the set duration for its start when started_at is missing', () => {
    const result = computeWorkoutChangeTime([
      exercise('deadlift', [{ completed_at: at(1) }]),
      exercise('pushup', [{ completed_at: at(10), duration: 300 }]),
    ]);
    expect(result?.changes[0]).toMatchObject({ seconds: 240, exact: true });
    expect(result?.workSeconds).toBe(300);
  });

  it('counts switching inside a superset as rest, not as a change', () => {
    const result = computeWorkoutChangeTime([
      exercise('press', [{ started_at: at(0), completed_at: at(1) }]),
      exercise(
        'french',
        [
          { started_at: at(4), completed_at: at(5) },
          { started_at: at(7), completed_at: at(8) },
        ],
        1
      ),
      exercise(
        'cable',
        [
          { started_at: at(5, 20), completed_at: at(6) },
          { started_at: at(8, 20), completed_at: at(9) },
        ],
        1
      ),
    ]);
    expect(result?.changes).toHaveLength(1);
    expect(result?.changes[0]).toMatchObject({
      fromKey: 'press',
      toKey: 'french',
      seconds: 180,
    });
    expect(result?.restSeconds).toBe(20 + 60 + 20);
  });

  it('follows the order the sets were done in, not plan order', () => {
    const result = computeWorkoutChangeTime([
      exercise('first-in-plan', [{ started_at: at(10), completed_at: at(11) }]),
      exercise('second-in-plan', [{ started_at: at(0), completed_at: at(1) }]),
    ]);
    expect(result?.changes[0]).toMatchObject({
      fromKey: 'second-in-plan',
      toKey: 'first-in-plan',
      seconds: 540,
    });
  });

  it('ignores a gap too long to be a changeover', () => {
    const late = new Date(
      Date.parse(at(1)) + (WORKOUT_CHANGE_MAX_GAP_SECONDS + 60) * 1000
    ).toISOString();
    expect(
      computeWorkoutChangeTime([
        exercise('bench', [{ completed_at: at(1) }]),
        exercise('squat', [{ completed_at: late }]),
      ])
    ).toBeNull();
  });

  it('treats a start after the end as unknown', () => {
    const result = computeWorkoutChangeTime([
      exercise('bench', [{ completed_at: at(1) }]),
      exercise('squat', [{ started_at: at(9), completed_at: at(5) }]),
    ]);
    expect(result?.changes[0]).toMatchObject({ seconds: 240, exact: false });
  });
});
