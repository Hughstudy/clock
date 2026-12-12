import { TIDE_MINUTES, tideRhythm } from '../logic/tide'

export const rhythm = tideRhythm(4000, 6000)
export const startTide = { type: 'startBreak', phase: 'shortBreak', durationMinutes: TIDE_MINUTES } as const
export const tideCopy = {
  title: '潮汐呼吸', length: `${TIDE_MINUTES} 分钟`, ask: '要一起调息一分钟吗？', accept: '好呀', decline: '先不用',
  inhale: '吸气', exhale: '呼气', finished: '结束', pause: '暂停引导', resume: '继续引导', end: '结束引导',
} as const
