import type { SceneLight, SceneLightPalette } from '../logic/daylight'

// Three light studies of one shore. Keep the disk pale for the instructions,
// and carry its light down through the water to the edge of the foam.
const day = {
  washTop: '#93c8e2', air: '#bededc', lowSky: '#fbe3cb', horizon: '#ffc798', rim: '#ffdcac',
  cloud: '#fffae9', haze: '#fff3be', halo: '#fff4ac', disk: '#fff7ce', edge: '#fffbd8',
  ridge: '#ceb2a7', hill: '#99a9ad', cape: '#618e99', bluff: '#91ada9', brush: '#699597',
  distance: '#749fbc', water: '#79b5cc', swell: '#74c8ce', shallows: '#abdbcd',
  trail: '#ffd292', shimmer: '#fff3b9', ripple: '#5dabc6', wave: '#73c3c9',
  glass: '#81c9cf', surf: '#a8e0d7', lip: '#d0edd4', foam: '#fff9e6',
  wet: '#dca889', shore: '#f6c894', sand: '#ffe0ad', floor: '#ffeacb', shadow: '#ba8064',
}

export type TideLight = SceneLight<keyof typeof day>

export const TIDE_LIGHT: SceneLightPalette<keyof typeof day> = {
  stops: [
    day,
    {
      washTop: '#858faf', air: '#ad9eba', lowSky: '#e5b4b9', horizon: '#ffa980', rim: '#ffcb9c',
      cloud: '#e7c5c7', haze: '#ffd198', halo: '#ffdc9e', disk: '#ffeab8', edge: '#fff4d2',
      ridge: '#a6899a', hill: '#737999', cape: '#545e83', bluff: '#737f96', brush: '#5b6985',
      distance: '#696d99', water: '#8987a8', swell: '#7aa2b9', shallows: '#96bcc0',
      trail: '#ffb18d', shimmer: '#ffdeb0', ripple: '#5b7e9f', wave: '#6e9eb3',
      glass: '#78a6b9', surf: '#9bbec7', lip: '#d6d0cc', foam: '#fff1dc',
      wet: '#b48b8b', shore: '#d8a495', sand: '#e9b9a5', floor: '#f3cbb2', shadow: '#8e5e67',
    },
    {
      washTop: '#1c2850', air: '#233765', lowSky: '#394f83', horizon: '#6578a3', rim: '#91a7c9',
      cloud: '#566a97', haze: '#94b8e4', halo: '#96c8ff', disk: '#e9f5ff', edge: '#c9e5ff',
      ridge: '#465885', hill: '#304672', cape: '#20355b', bluff: '#374c74', brush: '#263c61',
      distance: '#293f6e', water: '#305382', swell: '#35739b', shallows: '#5997b0',
      trail: '#7fafd7', shimmer: '#cdf3ff', ripple: '#284974', wave: '#356690',
      glass: '#3d749e', surf: '#528cae', lip: '#86b5c9', foam: '#d5efff',
      wet: '#434b71', shore: '#646487', sand: '#737398', floor: '#5b5f80', shadow: '#14234a',
    },
  ],
  dim: [0, 0, 0],
  dimTint: '#ffffff',
}
