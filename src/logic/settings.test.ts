import { describe, expect, it } from 'vitest'
import { spec } from '../data/spec'
import { applySettingsPatch, defaultSettings, sameSettings, sanitizeSettings } from './settings'

describe('tide sound preference', () => {
  it('starts silent even with chimes enabled and repairs only a malformed wave preference', () => {
    const settings = { ...defaultSettings(spec), soundEnabled: true }
    expect(settings.tideSoundEnabled).toBe(false)
    expect(sanitizeSettings({ ...settings, tideSoundEnabled: 'true' }, spec)).toEqual({
      settings, issues: ['settings.tideSoundEnabled'],
    })
  })

  it('changes independently of the completion chime and preserves other settings', () => {
    const current = defaultSettings(spec)
    const waves = applySettingsPatch(current, { tideSoundEnabled: true }, spec)
    expect(waves).toEqual({ ...current, tideSoundEnabled: true })
    expect(sameSettings(current, waves)).toBe(false)
    const both = applySettingsPatch(waves, { soundEnabled: true }, spec)
    expect(both).toEqual({ ...waves, soundEnabled: true })
    expect(applySettingsPatch(both, { tideSoundEnabled: false }, spec)).toEqual({ ...current, soundEnabled: true })
  })
})

describe('motion preference', () => {
  it('loads the configured default for older settings without a repair warning', () => {
    const { motionEnabled: _, encouragementEnabled: __, ...old } = defaultSettings(spec)
    expect(sanitizeSettings(old, spec)).toEqual({ settings: { ...old, motionEnabled: true, encouragementEnabled: true }, issues: [] })
    const quietDefault = { ...spec, presentation: { ...spec.presentation, motionEnabledDefault: false } }
    expect(sanitizeSettings(old, quietDefault).settings.motionEnabled).toBe(false)
  })

  it('keeps an explicit false and reports invalid values without changing other preferences', () => {
    const current = { ...defaultSettings(spec), soundEnabled: false, motionEnabled: false }
    expect(sanitizeSettings(current, spec)).toEqual({ settings: current, issues: [] })
    expect(sanitizeSettings({ ...current, motionEnabled: 'yes' }, spec)).toEqual({
      settings: { ...current, motionEnabled: true }, issues: ['settings.motionEnabled'],
    })
  })

  it('merges the preference as one field and preserves newer duration and sound edits', () => {
    const changedDuration = applySettingsPatch(defaultSettings(spec), { durationsMinutes: { focus: 15 }, soundEnabled: false }, spec)
    const quiet = applySettingsPatch(changedDuration, { motionEnabled: false }, spec)
    expect(quiet).toEqual({ durationsMinutes: { focus: 15, shortBreak: 5, longBreak: 15 }, soundEnabled: false, tideSoundEnabled: false, motionEnabled: false, encouragementEnabled: true, sceneVarietyEnabled: true })
    expect(sameSettings(changedDuration, quiet)).toBe(false)
    expect(applySettingsPatch(quiet, { durationsMinutes: { longBreak: 20 } }, spec).motionEnabled).toBe(false)
  })
})

describe('scene variety preference', () => {
  it('upgrades absent values without a repair warning and validates malformed data', () => {
    const { sceneVarietyEnabled: _, ...legacy } = defaultSettings(spec)
    expect(sanitizeSettings(legacy, spec)).toEqual({ settings: defaultSettings(spec), issues: [] })
    expect(sanitizeSettings({ ...legacy, sceneVarietyEnabled: 'false' }, spec)).toEqual({
      settings: defaultSettings(spec), issues: ['settings.sceneVarietyEnabled'],
    })
  })

  it('patches only display preference while retaining sound, duration and motion edits', () => {
    const latest = applySettingsPatch(defaultSettings(spec), { durationsMinutes: { focus: 15 }, soundEnabled: false, motionEnabled: false }, spec)
    const hidden = applySettingsPatch(latest, { sceneVarietyEnabled: false }, spec)
    expect(hidden).toEqual({ ...latest, sceneVarietyEnabled: false })
    expect(sanitizeSettings(hidden, spec)).toEqual({ settings: hidden, issues: [] })
    expect(sameSettings(latest, hidden)).toBe(false)
    expect(applySettingsPatch(hidden, { encouragementEnabled: false }, spec).sceneVarietyEnabled).toBe(false)
  })
})

describe('encouragement preference', () => {
  it('defaults for older data, keeps an explicit choice and patches independently', () => {
    const { encouragementEnabled: _, ...old } = defaultSettings(spec)
    expect(sanitizeSettings(old, spec)).toEqual({ settings: defaultSettings(spec), issues: [] })
    const off = applySettingsPatch(defaultSettings(spec), { encouragementEnabled: false }, spec)
    expect(off).toEqual({ ...defaultSettings(spec), encouragementEnabled: false })
    expect(sanitizeSettings(off, spec).settings.encouragementEnabled).toBe(false)
    expect(sanitizeSettings({ ...off, encouragementEnabled: 1 }, spec).issues).toEqual(['settings.encouragementEnabled'])
    expect(sameSettings(off, defaultSettings(spec))).toBe(false)
  })
})
