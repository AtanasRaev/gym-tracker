import { ApiError } from '../api/auth'
import type { PreviousExercise, Session, SessionExercise, SessionInput } from '../api/sessions'
import type { ExerciseSetting } from '../api/settings'
import { newKey, toNumber, toText } from '../format'

export interface DraftSet {
  dropSet: boolean
  key: string
  id?: number
  /** From the backend. Not sent back. */
  targetReps: number | null
  reps: string
  kg: string
  completed: boolean
}

export interface DraftExercise {
  selected: boolean
  added: boolean
  supersetNext: boolean
  slotId: number | null
  rest: string
  key: string
  id?: number
  exerciseId: number
  exerciseName: string
  imageUrls: string[]
  sets: DraftSet[]
  /** From the backend. Not sent back. */
  variant: number | null
  /** From the backend. Not sent back. */
  previous: PreviousExercise | null
  settings: ExerciseSetting[]
}

export interface Draft {
  name: string
  notes: string
  exercises: DraftExercise[]
}

function toDraftExercise(e: SessionExercise): DraftExercise {
  return {
    key: newKey(),
    id: e.id,
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    imageUrls: e.imageUrls ?? [],
    variant: e.variant,
    selected: e.selected ?? true,
    slotId: e.slotId ?? null,
    added: e.added,
    supersetNext: e.supersetNext,
    rest: toText(e.restSeconds),
    previous: e.previous,
    settings: e.settings,
    sets: e.sets.map((s) => ({
      key: newKey(),
      id: s.id,
      dropSet: s.dropSet,
      targetReps: s.targetReps,
      reps: toText(s.reps),
      kg: s.kg === 0 && s.completed ? '' : toText(s.kg),
      completed: s.completed,
    })),
  }
}

export function toDraft(session: Session): Draft {
  return { name: session.name, notes: session.notes ?? '', exercises: session.exercises.map(toDraftExercise) }
}

export function toInput(draft: Draft): SessionInput {
  draft.exercises.forEach((exercise, i) => {
    if (exercise.rest && (!/^\d+$/.test(exercise.rest) || Number(exercise.rest) > 3600)) {
      throw new ApiError(400, `Enter 0 to 3600 seconds for ${exercise.exerciseName}.`)
    }
    exercise.sets.forEach((set, j) => {
      const path = `exercises[${i}].sets[${j}]`
      const label = `${exercise.exerciseName}, set ${j + 1}`
      if (set.reps.trim() && !/^\d+$/.test(set.reps.trim())) {
        throw new ApiError(400, 'Invalid reps', { [`${path}.reps`]: `${label} needs a whole number of reps.` })
      }
      if (set.kg.trim() && !/^(?:\d+([.,]\d{0,2})?|[.,]\d{1,2})$/.test(set.kg.trim())) {
        throw new ApiError(400, 'Invalid weight', { [`${path}.kg`]: `${label} needs a weight with up to two decimals.` })
      }
    })
  })
  return {
    name: draft.name.trim() || 'Workout',
    notes: draft.notes.trim() || null,
    exercises: draft.exercises.map((e) => ({
      id: e.id,
      exerciseId: e.exerciseId,
      restSeconds: toNumber(e.rest) ?? 0,
      selected: e.selected,
      supersetNext: e.supersetNext,
      sets: e.sets.map((s) => ({
        id: s.id,
        dropSet: s.dropSet,
        reps: toNumber(s.reps),
        kg: toNumber(s.kg) ?? (s.completed ? 0 : null),
        completed: s.completed,
      })),
    })),
  }
}

/**
 * Copies the new IDs from the save response into the draft. The draft can have changed while
 * the request was in progress, so match by the keys of the draft that was sent, not by index.
 */
export function mergeSaved(current: Draft, sent: Draft, saved: Session): Draft {
  const exercises = new Map<string, SessionExercise>()
  const setIds = new Map<string, number>()
  sent.exercises.forEach((e, i) => {
    const result = saved.exercises[i]
    if (!result) return
    exercises.set(e.key, result)
    e.sets.forEach((s, j) => {
      const id = result.sets[j]?.id
      if (id !== undefined) setIds.set(s.key, id)
    })
  })
  return {
    ...current,
    exercises: current.exercises.map((e) => {
      const result = exercises.get(e.key)
      return {
        ...e,
        id: e.id ?? result?.id,
        imageUrls: result?.imageUrls ?? e.imageUrls,
        previous: result ? result.previous : e.previous,
        settings: e.id === undefined && result ? result.settings : e.settings,
        sets: e.sets.map((s) => ({ ...s, id: s.id ?? setIds.get(s.key) })),
      }
    }),
  }
}
