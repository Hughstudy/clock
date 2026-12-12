import { useId, type ReactNode } from 'react'
import { blueCompanionSpec } from '../../data/blue-companion'

const { parts } = blueCompanionSpec
const outline = { stroke: '#3974a5', strokeWidth: 1.38 }
const mirror = 'translate(240 0) scale(-1 1)'

function Pair({ children }: { children: ReactNode }) {
  return <>{children}<g transform={mirror}>{children}</g></>
}

export function TideCompanion() {
  const id = 'tide-' + useId().replace(/:/g, '')
  const paint = (name: string) => `url(#${id}-${name})`

  return <g data-scene-part="creature" transform="translate(-12 259) scale(1.725)" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={`${id}-coat`} x1="16%" y1="4%" x2="80%" y2="100%">
        <stop stopColor="#c2e6ff"/><stop offset=".48" stopColor="#82c1ef"/><stop offset="1" stopColor="#528ed4"/>
      </linearGradient>
      <linearGradient id={`${id}-front`} x1=".15" y1="0" x2=".65" y2="1">
        <stop stopColor="#FFFFFF"/><stop offset="1" stopColor="#DDF1FF"/>
      </linearGradient>
      <linearGradient id={`${id}-armblue`} x1=".2" y1=".08" x2=".5" y2="1">
        <stop stopColor="#a7d9ff"/><stop offset=".55" stopColor="#7fbcf0"/><stop offset="1" stopColor="#5da2df"/>
      </linearGradient>
      <linearGradient id={`${id}-footblue`} x2=".24" y2="1">
        <stop stopColor="#91ccfa"/><stop offset="1" stopColor="#518bcd"/>
      </linearGradient>
      <linearGradient id={`${id}-seat`} x2=".05" y2="1">
        <stop stopColor="#ffe8a9"/><stop offset=".6" stopColor="#ffb47c"/><stop offset="1" stopColor="#de8863"/>
      </linearGradient>
      <radialGradient id={`${id}-light`}>
        <stop stopColor="#fff"/><stop offset=".5" stopColor="#fffae7"/><stop offset="1" stopColor="#ffe396" stopOpacity="0"/>
      </radialGradient>
    </defs>
    <g data-part="cushion">
      <ellipse cx="120" cy="170" rx="72" ry="10" fill="#3d6b9e" opacity=".17"/>
      <path d="M49 158 C49 146 82 142 120 142 C159 142 191 146 191 158 Q192 174 169 175 C143 179 97 179 71 175 Q48 174 49 158Z" fill={paint('seat')} stroke="#af7565" strokeWidth="1.45"/>
      <path d="M49 158 C49 144 99 143 120 143 C146 143 191 145 191 158 C191 173 51 173 49 158Z" fill="#ffd7a1" stroke="#d98d63" strokeWidth="1.25"/>
      <path d="M56 166 C79 176 162 176 184 166" stroke="#ffedc5" strokeDasharray="2.5 3" strokeWidth="1.2" fill="none"/>
      <ellipse cx="120" cy="158" rx="56" ry="8.5" fill="#c17e55" opacity=".3"/>
    </g>
    <path data-part="tuft" transform="translate(0 2.6) rotate(1.35 115 41)" d={parts.tuft!.d} {...outline} fill={paint('coat')}/>
    <path data-part="body" {...outline} fill={paint('coat')}
      d="M120 40.6 C147 39.6 167 56.6 173 82.3 C178.5 104 186.5 120 173 140 C163 155 143 160 121 160 C95 160 75 156 65 141 C51.5 123 61.5 104 66 83.3 C71 58.6 91 41.6 120 40.6 Z"/>
    <path d="M72 74 C80 53 98 42.1 120 42.1 C146 41.5 166 59 171 82 C166 62 143 45 120 45 C97 45 82 54.8 72 74 Z" fill="#fffbdc" opacity=".49"/>
    <path transform="translate(0 2.6)" d={parts.shine!.d} fill="#edf7f5" opacity=".57"/>
    <path className="tide-belly" fill={paint('front')} d="M88 135 C90 114 149 111 154 134 C157 151 139 155 121 155 C104 155 85 151 88 135 Z"/>
    <ellipse className="tide-belly-glow" fill={paint('light')} cx="120" cy="134" rx="33" ry="24" opacity=".09"/>
    <g transform="translate(-1 0)">
      <g fill="#ffc3b6" transform="translate(0 -1)">
        <Pair><ellipse cx="88" cy="111" rx="8.4" ry="4.45"/></Pair>
      </g>
      <g className="tide-lids" data-focus-rig="eyes" opacity="1" stroke="#204B72" strokeWidth="2.35" fill="none">
        <path d={parts.eyesResting!.d}/>
      </g>
      <g className="tide-awake" opacity="0">
        <Pair>
          <path d={parts.eyeLeft!.d} fill="#204B72"/>
          <path d={parts.eyeShineLeft!.d} fill="white"/>
        </Pair>
      </g>
      <path className="tide-smile" stroke="#204B72" strokeWidth="2.3" fill="none" d="M114 107 Q120 113 126 107"/>
    </g>
    <g data-part="feet">
      <Pair>
        <g transform="rotate(-24 87 152)">
          <path d="M70 153 C70 144 76 139 86 139 C94 139 103 144 104 153 C104 161 97 166 87 166 C77 166 70 161 70 153 Z" {...outline} fill={paint('footblue')}/>
          <ellipse cx="86" cy="153" rx="10.8" ry="7.8" fill="#bce4ff" opacity=".72"/>
        </g>
      </Pair>
    </g>
    {['left', 'right'].map(side => <g key={side} transform={side === 'right' ? mirror : undefined}>
      <path d="M66 122 Q65 141 88 145 Q98 145 99 136 Q82 146 66 122Z" fill="#325c8b" opacity=".14"/>
      <path data-scene-hand={side} {...outline} fill={paint('armblue')} d="M69 108 C62 109 61 124 68 133 C74 141 87 146 96 140 C102 136 98 128 91 129 C83 129 79 126 77 118 C76 111 74 107 69 108Z"/>
      <path d="M68 114Q66 118 68 123" fill="none" stroke="#d9f1ff" opacity=".62" strokeWidth="1.7"/>
    </g>)}
  </g>
}
