import type { LiveShift, Unit } from './schemas'

/** A county watch has a single parent ID. Only its assigned apparatus establish station coverage. */
export function stationCoverage(shifts: LiveShift[], units: Unit[], stationId: string): LiveShift[] {
  if (stationId === 'all') return shifts
  const minimums = new Map(units.filter(unit => unit.station_id === stationId).map(unit => [unit.unit_id, unit.minimum_staff]))
  return shifts.flatMap(shift => {
    if (shift.station_id) return shift.station_id === stationId ? [shift] : []
    const crew = shift.assigned_personnel.filter(person => minimums.has(person.unit_id))
    if (!crew.length) return []
    const apparatus = new Set(crew.map(person => person.unit_id))
    const required = Array.from(apparatus).reduce((sum, id) => sum + minimums.get(id)!, 0)
    const present = crew.filter(person => person.clocked_in_at && !person.clocked_out_at).length
    return [{
      ...shift, assigned_personnel: crew, assigned_count: crew.length,
      clocked_in_count: present, required_headcount: required,
      status: present < required ? 'understaffed' : present === required ? 'fully_staffed' : 'over_staffed',
    }]
  })
}
