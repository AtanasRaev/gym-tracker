import { useState } from 'react'
import { ApiError } from '../api/auth'
import { formatSetting, saveSettings, type ExerciseSetting, type SettingUnit } from '../api/settings'
import { newKey, toNumber, toText } from '../format'

interface Row {
  key: string
  name: string
  value: string
  unit: SettingUnit
}

interface SettingsEditorProps {
  exerciseId: number
  settings: ExerciseSetting[]
  onSaved: (settings: ExerciseSetting[]) => void
}

/**
 * The machine settings of the user for one exercise, for example "Seat 5" and "Backrest 30°".
 * They are the same in every program and session.
 */
export default function SettingsEditor({ exerciseId, settings, onSaved }: SettingsEditorProps) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function startEdit() {
    setError(null)
    setRows(
      settings.length > 0
        ? settings.map((s) => ({ key: newKey(), name: s.name, value: toText(s.value), unit: s.unit }))
        : [{ key: newKey(), name: '', value: '', unit: 'POSITION' }],
    )
  }

  function change(key: string, patch: Partial<Row>) {
    setRows((current) => current?.map((row) => (row.key === key ? { ...row, ...patch } : row)) ?? null)
  }

  async function save() {
    if (!rows) return
    // An empty row is not a setting. Ignore it.
    const filled = rows.filter((row) => row.name.trim() || row.value.trim())
    for (const row of filled) {
      if (!row.name.trim()) return setError('Give each setting a name, for example "Seat".')
      if (toNumber(row.value) === null) return setError(`Enter a number for "${row.name.trim()}".`)
    }
    setSaving(true)
    setError(null)
    try {
      const saved = await saveSettings(
        exerciseId,
        filled.map((row) => ({ name: row.name.trim(), value: toNumber(row.value)!, unit: row.unit })),
      )
      onSaved(saved)
      setRows(null)
    } catch (err) {
      const first = err instanceof ApiError ? Object.values(err.fieldErrors)[0] : undefined
      setError(first ?? (err instanceof ApiError ? err.message : 'Could not save the settings.'))
    } finally {
      setSaving(false)
    }
  }

  if (!rows) {
    return (
      <div className="settings">
        {settings.map((s) => (
          <span key={s.id} className="settings-chip">
            {formatSetting(s)}
          </span>
        ))}
        <button type="button" className="link-button" onClick={startEdit}>
          {settings.length > 0 ? 'Edit settings' : 'Add machine settings'}
        </button>
      </div>
    )
  }

  return (
    <div className="settings-editor">
      {rows.map((row) => (
        <div key={row.key} className="settings-row">
          <input
            aria-label="Setting name"
            placeholder="Seat"
            maxLength={100}
            value={row.name}
            onChange={(e) => change(row.key, { name: e.target.value })}
          />
          <input
            aria-label="Value"
            placeholder="5"
            inputMode="decimal"
            value={row.value}
            onChange={(e) => change(row.key, { value: e.target.value })}
          />
          <select
            aria-label="Unit"
            value={row.unit}
            onChange={(e) => change(row.key, { unit: e.target.value as SettingUnit })}
          >
            <option value="POSITION">Position</option>
            <option value="DEGREES">Degrees</option>
          </select>
          <button
            type="button"
            className="icon-button"
            aria-label="Remove setting"
            onClick={() => setRows((current) => current?.filter((r) => r.key !== row.key) ?? null)}
          >
            ×
          </button>
        </div>
      ))}
      {error && <p className="field-error">{error}</p>}
      <div className="settings-actions">
        <button
          type="button"
          className="link-button"
          disabled={rows.length >= 10}
          onClick={() => setRows((current) => [...(current ?? []), { key: newKey(), name: '', value: '', unit: 'POSITION' }])}
        >
          Add setting
        </button>
        <span className="spacer" />
        <button type="button" className="button button--ghost" onClick={() => setRows(null)} disabled={saving}>
          Cancel
        </button>
        <button type="button" className="button button--primary button--small" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}
