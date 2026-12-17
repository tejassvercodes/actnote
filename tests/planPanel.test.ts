import { afterEach, describe, expect, it, vi } from 'vitest'
import { env } from '../src/config/env'
import { buildPlanPanel, createPanelSync, nextPanel } from '../src/lib/planPanel'
import { AREA_LABEL } from '../src/lib/profile'
import { DEFAULT_SETTINGS, getState, type AppState, type Task } from '../src/lib/store'

const date = '2026-12-17'
const noon = new Date(2026, 11, 17, 12)
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, text: 'Task ' + id, minutes: 10, carried: 0, done: false, priority: 'medium', source: 'manual', ...patch,
})

function fixture(tasks: Task[] = [task('a')]): AppState {
  return {
    ...getState(), onboarded: true, settings: { ...DEFAULT_SETTINGS },
    days: { [date]: { date, tasks, focusMinutes: 0, oneThingId: 'a', plannedAt: 1, openedAt: 2 } },
  }
}

describe('Today in the notification panel', () => {
  it('defaults on and hides an empty day, absent day, disabled panel or deleted account data', () => {
    expect(DEFAULT_SETTINGS.planPanel).toBe(true)
    expect(buildPlanPanel(fixture([]), noon)).toBeNull()
    expect(buildPlanPanel({ ...fixture(), days: {} }, noon)).toBeNull()
    const state = fixture()
    state.settings.planPanel = false
    expect(buildPlanPanel(state, noon)).toBeNull()
    expect(buildPlanPanel(getState(), noon)).toBeNull()
  })

  it('removes every task detail from the sealed payload before it reaches Android', () => {
    const state = fixture([task('a', { area: 'money', priority: 'high' }), task('b', { done: true })])
    delete state.days[date].openedAt
    expect(buildPlanPanel(state, noon)).toEqual({
      header: '🔒 Your plan is sealed · open ActNote to see it',
      sub: '', left: 1, sealed: true, bubbles: [], more: 0,
    })
    state.days[date].openedAt = 10
    expect(buildPlanPanel(state, noon)?.header).toBe('Task a')
  })

  it('uses the main task, stable section order, completed order, categories and fallback', () => {
    const state = fixture([
      task('a', { area: 'home', priority: 'low' }),
      task('b', { area: 'family', done: true }),
      task('c', { area: 'health', priority: 'high' }),
      task('d', { area: 'work', priority: 'high' }),
      task('e'),
      task('f', { priority: 'high', done: true }),
    ])
    const panel = buildPlanPanel(state, noon)!
    expect(panel.header).toBe('Task a')
    expect(panel.sub).toBe('4 of 6 left')
    expect(panel.more).toBe(0)
    expect(panel.bubbles).toEqual([
      { emoji: AREA_LABEL.health.emoji, high: true, done: false },
      { emoji: AREA_LABEL.work.emoji, high: true, done: false },
      { emoji: '•', high: false, done: false },
      { emoji: AREA_LABEL.home.emoji, high: false, done: false },
      { emoji: '', high: false, done: true },
      { emoji: '', high: false, done: true },
    ])
  })

  it.each([7, 9, 20])('keeps six bubbles and counts all %i tasks', total => {
    const state = fixture(Array.from({ length: total }, (_, i) => task(String(i), {done: i < 2})))
    const panel = buildPlanPanel(state, noon)!
    expect(panel.bubbles).toHaveLength(6)
    expect(panel.more).toBe(total - 6)
    expect(panel.left).toBe(total - 2)
    expect(panel.sub).toBe(`${total - 2} of ${total} left`)
  })

  it('falls back to the first open row if the main task is done', () => {
    const state = fixture([task('a', { done: true }), task('b'), task('c', { priority: 'high' })])
    expect(buildPlanPanel(state, noon)?.header).toBe('Task c')
  })

  it('shows only outline residue when all tasks are complete', () => {
    const state = fixture([task('a', {done: true, priority: 'high', area: 'money'})])
    delete state.days[date].openedAt
    expect(buildPlanPanel(state, noon)).toMatchObject({
      header: 'All done today ✨', sealed: false, sub: '', left: 0,
      bubbles: [{emoji: '', high: false, done: true}],
    })
  })

  it('stages only a sealed summary overnight and cancels it when off', () => {
    const state = fixture([])
    state.days['2026-12-18'] = { date:'2026-12-18', focusMinutes:0, tasks:[task('secret')], plannedAt:1 }
    const staged = nextPanel(state, noon)
    expect(staged.at).toBe(new Date(2026,11,18,4).getTime())
    expect(staged.until).toBe(new Date(2026,11,19,4).getTime())
    expect(staged.payload?.sealed).toBe(true)
    expect(JSON.stringify(staged)).not.toContain('secret')
    state.settings.planPanel = false
    expect(nextPanel(state,noon)).toEqual({ at:0, until:0, payload:null })
  })

  it('waits until the 4 AM logical boundary to switch to the next sealed plan', () => {
    const state = fixture()
    state.days['2026-12-18'] = { date:'2026-12-18', focusMinutes:0, tasks:[task('next')], plannedAt:1 }
    expect(buildPlanPanel(state, new Date(2026, 11, 18, 3, 59))?.header).toBe('Task a')
    expect(buildPlanPanel(state, new Date(2026, 11, 18, 4))?.sealed).toBe(true)
  })
})

describe('panel updates', () => {
  afterEach(() => vi.useRealTimers())

  function setup() {
    vi.useFakeTimers()
    vi.setSystemTime(noon)
    const plugin = { show: vi.fn(), hide: vi.fn(), stageNext: vi.fn(), addListener: vi.fn() }
    return { ...plugin, sync: createPanelSync(plugin), tick: () => vi.advanceTimersByTimeAsync(env.planPanel.debounceMs) }
  }

  it('coalesces changes, skips draft typing and forces a refresh after dismissal on resume', async () => {
    const { show, sync, tick } = setup()
    sync(fixture())
    const changed = fixture([task('a', {priority: 'high'})])
    sync(changed)
    await tick()
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][0].bubbles[0].high).toBe(true)
    sync({ ...changed, draft:'typed' })
    await tick()
    expect(show).toHaveBeenCalledTimes(1)
    sync(changed, true)
    await tick()
    expect(show).toHaveBeenCalledTimes(2)
  })

  it('updates tomorrow without re-posting the current day', async () => {
    const { show, sync, tick, stageNext } = setup()
    const state = fixture()
    sync(state)
    await tick()
    state.days['2026-12-18'] = {date:'2026-12-18',focusMinutes:0,tasks:[task('b')],plannedAt:1}
    sync(state)
    await tick()
    expect(show).toHaveBeenCalledOnce()
    expect(stageNext).toHaveBeenCalledTimes(2)
  })

  it('cancels an unsent update immediately on deletion or disable', async () => {
    const { show, hide, sync, tick } = setup()
    sync(fixture())
    sync(getState())
    await tick()
    expect(show).not.toHaveBeenCalled()
    expect(hide).toHaveBeenCalledOnce()
  })

  it('replaces an open view with a redacted one without waiting for debounce', async () => {
    const { show, sync, tick } = setup()
    const state = fixture()
    sync(state)
    await tick()
    delete state.days[date].openedAt
    sync(state)
    await vi.advanceTimersByTimeAsync(0)
    expect(show.mock.calls.at(-1)?.[0].sealed).toBe(true)
  })

  it('does nothing without a native bridge', () => {
    expect(() => createPanelSync(null)(fixture())).not.toThrow()
  })
})
