interface Slot {
  key: string
  slotId?: number | null
  supersetNext: boolean
}

export function sameSlot(a: Slot, b: Slot) {
  return a.key === b.key || (a.slotId != null && a.slotId === b.slotId)
}

// Keep all variations together when inserting the partner.
export function insertPartner<T extends Slot>(exercises: T[], key: string, partner: T): T[] {
  const source = exercises.find((e) => e.key === key)
  if (!source) return exercises
  const linked = exercises.map((e) => sameSlot(e, source) ? { ...e, supersetNext: true } : e)
  const last = linked.findLastIndex((e) => sameSlot(e, source))
  linked.splice(last + 1, 0, partner)
  return linked
}
