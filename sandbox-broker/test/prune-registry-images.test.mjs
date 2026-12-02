import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planDeletions } from '../scripts/prune-registry-images.mjs'

const day = (n, tags = []) => ({ id: `image_${n}`, createdAt: new Date(Date.UTC(2026, 10, n)).toISOString(), tags })

test('keeps the newest images and deletes the rest, oldest first', () => {
  const images = [day(5), day(1), day(3), day(4), day(2)]
  assert.deepEqual(planDeletions(images, { keep: 2 }).map((image) => image.id), ['image_1', 'image_2', 'image_3'])
})

test('deletes nothing when the repository is within the limit', () => {
  assert.deepEqual(planDeletions([day(1), day(2)], { keep: 2 }), [])
  assert.deepEqual(planDeletions([], { keep: 2 }), [])
})

test('never deletes an image tagged latest, however old', () => {
  const images = [day(1, ['latest', 'abc123']), day(2), day(3), day(4)]
  assert.deepEqual(planDeletions(images, { keep: 2 }).map((image) => image.id), ['image_2'])
})

test('spares images pushed within the slack before the oldest kept one', () => {
  const kept = { id: 'index', createdAt: '2026-11-10T12:00:00Z', tags: ['abc'] }
  const child = { id: 'child', createdAt: '2026-11-10T11:59:55Z', tags: [] }
  const old = { id: 'old', createdAt: '2026-11-01T00:00:00Z', tags: ['def'] }
  assert.deepEqual(planDeletions([kept, child, old], { keep: 1 }).map((image) => image.id), ['old'])
})

test('rejects a keep count below one', () => {
  assert.throws(() => planDeletions([day(1)], { keep: 0 }))
})
