import { useMemo, type CSSProperties } from 'react'
import { SCENE_LIGHT } from '../../data/scene-light'
import { TIDE_LIGHT } from '../../data/tide-light'
import { resolveSceneLight, SKY_INK, type SceneLight } from '../../logic/daylight'

export type SceneSetting = keyof typeof SCENE_LIGHT
export type { SceneLight }

/** The light for one setting at a level of night (0 to 1). Null where no scenery is drawn. */
export function useSceneLight(setting: SceneSetting | null, night: number): SceneLight | null {
  return useMemo(() => setting ? resolveSceneLight(SCENE_LIGHT[setting], night) : null, [setting, night])
}

/** Extend the active illustration behind the clock and the controls. */
export function useFocusLight(setting: SceneSetting | 'coast' | 'plain', night: number) {
  const room = useSceneLight(setting === 'plain' || setting === 'coast' ? null : setting, night)
  return useMemo(() => {
    const coast = setting === 'coast' ? resolveSceneLight(TIDE_LIGHT, night) : null
    const light = coast ?? room
    const sceneStyle = light ? {
      '--sky': light.sky, '--floor': light.floor,
      ...(coast && {
        '--tide-ink': SKY_INK[coast.skyInk], '--tide-shade': Math.min(1, 2 * coast.night),
        '--tide-air': coast.colors.air, '--tide-sand': coast.colors.sand,
      }),
    } as CSSProperties : undefined
    return { coast, sceneStyle, skyInk: light?.skyInk ?? 'default' }
  }, [setting, room, night])
}
