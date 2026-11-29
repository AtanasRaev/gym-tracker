import { getJson, sendJson } from './client'

export type SettingUnit = 'POSITION' | 'DEGREES'

export interface ExerciseSetting {
  id: number
  name: string
  value: number
  unit: SettingUnit
  position: number
}

export interface ExerciseSettingInput {
  name: string
  value: number
  unit: SettingUnit
}

export function fetchSettings(exerciseId: number): Promise<ExerciseSetting[]> {
  return getJson(`/api/exercises/${exerciseId}/settings`)
}

/** Replaces all settings of the user for the exercise. */
export function saveSettings(exerciseId: number, settings: ExerciseSettingInput[]): Promise<ExerciseSetting[]> {
  return sendJson('PUT', `/api/exercises/${exerciseId}/settings`, { settings })
}

/** "Seat 5", "Backrest 30°". */
export function formatSetting(setting: Pick<ExerciseSetting, 'name' | 'value' | 'unit'>): string {
  return `${setting.name} ${setting.value}${setting.unit === 'DEGREES' ? '°' : ''}`
}
