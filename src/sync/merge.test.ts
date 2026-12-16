import { mergeRecords, mergeSnapshots } from './merge'
import type { Base } from '@/domain/types'
import type { Snapshot } from '@/db/backup'

type R = Base & { name: string }
const r = (id: string, updatedAt: number, name = 'x', deleted = false): R => ({ id, updatedAt, deleted, name })
const byId = (a: R[]) => [...a].sort((x, y) => (x.id < y.id ? -1 : 1))

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.values(o as object).forEach(deepFreeze)
    Object.freeze(o)
  }
  return o
}

describe('mergeRecords', () => {
  it('merges a remote-only record', () => {
    const res = mergeRecords<R>([], [r('a', 1)])
    expect(res.merged).toEqual([r('a', 1)])
    expect(res.conflicts).toEqual([])
  })

  it('keeps local when newer', () => {
    expect(mergeRecords([r('a', 9, 'L')], [r('a', 5, 'R')]).merged).toEqual([r('a', 9, 'L')])
  })

  it('adopts remote when newer', () => {
    expect(mergeRecords([r('a', 5, 'L')], [r('a', 9, 'R')]).merged).toEqual([r('a', 9, 'R')])
  })

  it('both modified after lastSyncAt: newer wins, loser logged', () => {
    const res = mergeRecords([r('a', 5, 'L')], [r('a', 9, 'R')])
    expect(res.merged).toEqual([r('a', 9, 'R')])
    expect(res.conflicts).toEqual([{ id: 'a', lost: r('a', 5, 'L') }])
  })

  it('stale remote after lastSyncAt is not a conflict', () => {
    const res = mergeRecords([r('a', 9, 'L')], [r('a', 5, 'R')], { lastSyncAt: 7 })
    expect(res.merged).toEqual([r('a', 9, 'L')])
    expect(res.conflicts).toEqual([])
  })

  it('local delete beats older remote edit (no resurrection)', () => {
    const res = mergeRecords([r('a', 10, 'x', true)], [r('a', 5, 'edit')])
    expect(res.merged).toHaveLength(1)
    expect(res.merged[0].deleted).toBe(true)
  })

  it('newer remote tombstone is adopted over local live', () => {
    const res = mergeRecords([r('a', 5)], [r('a', 10, 'x', true)])
    expect(res.merged[0].deleted).toBe(true)
  })

  it('identical records yield no conflict', () => {
    expect(mergeRecords([r('a', 5)], [r('a', 5)]).conflicts).toEqual([])
  })

  it('same updatedAt, different content: commutative', () => {
    const a = [r('a', 5, 'A'), r('b', 1)]
    const b = [r('a', 5, 'B'), r('c', 2)]
    expect(byId(mergeRecords(a, b).merged)).toEqual(byId(mergeRecords(b, a).merged))
  })

  it('key order does not matter for equality', () => {
    const x = { id: 'a', updatedAt: 5, deleted: false, name: 'n' } as R
    const y = { name: 'n', deleted: false, updatedAt: 5, id: 'a' } as R
    expect(mergeRecords([x], [y]).conflicts).toEqual([])
  })

  it('is idempotent', () => {
    const a = [r('a', 5, 'A'), r('b', 3)]
    const b = [r('a', 9, 'B'), r('c', 2, 'x', true)]
    const m = mergeRecords(a, b).merged
    expect(mergeRecords(m, b).merged).toEqual(m)
  })

  it('does not mutate inputs', () => {
    const a = deepFreeze([r('a', 5, 'A')])
    const b = deepFreeze([r('a', 9, 'B'), r('b', 1)])
    expect(() => mergeRecords(a, b)).not.toThrow()
  })
})

describe('mergeSnapshots', () => {
  it('handles a missing table and reports table names', () => {
    const local = { accounts: [r('a', 5, 'L')] } as unknown as Snapshot
    const remote = {
      accounts: [r('a', 9, 'R')],
      goals: [r('g', 1)],
    } as unknown as Snapshot
    const res = mergeSnapshots(local, remote)
    expect(res.merged.accounts).toEqual([r('a', 9, 'R')])
    expect(res.merged.goals).toEqual([r('g', 1)])
    expect(res.conflicts).toEqual([{ table: 'accounts', id: 'a', lost: r('a', 5, 'L') }])
  })
})

describe('three-way convergence (Z7)', () => {
  it('A and B edit independently; merging on C in either order gives the same state', () => {
    const snap = (rows: R[]): Snapshot => ({
      accounts: [], categories: [], transactions: rows as never, installments: [], goals: [], holdings: [], settings: [],
    })
    const base0 = [r('x', 1, 'base'), r('y', 1, 'base'), r('z', 1, 'base')]
    const A = snap([r('x', 5, 'A'), r('y', 1, 'base'), r('z', 7, 'A-del', true), r('a', 3, 'A-new')])
    const B = snap([r('x', 6, 'B'), r('y', 4, 'B'), r('z', 2, 'B'), r('b', 3, 'B-new')])
    const C = snap(base0)
    const ab = mergeSnapshots(mergeSnapshots(C, A).merged, B).merged
    const ba = mergeSnapshots(mergeSnapshots(C, B).merged, A).merged
    expect(ab).toEqual(ba)
    expect(byId(ab.transactions as R[]).map((x) => `${x.id}:${x.name}`)).toEqual([
      'a:A-new', 'b:B-new', 'x:B', 'y:B', 'z:A-del',
    ])
  })
})
