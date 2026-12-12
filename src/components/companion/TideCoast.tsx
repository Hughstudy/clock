import { memo, useId } from 'react'
import type { TideLight } from '../../data/tide-light'

// One fixed drawing in the 390 × 620 design space. Only the coast stretches
// across the available screen. The disk and the sitter keep their proportions.
const lip = 'M-15 370 C30 361 60 384 111 376 S209 362 259 373 S353 356 411 371'

// A stable scatter of reflected light and sand, computed once, never on a clock tick.
function scatter() {
  let seed = 4382
  const next = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const glints = Array.from({ length: 45 }, (_, i) => {
    const x = Math.floor(380 * next()), y = Math.floor(246 + 65 * next())
    return <path key={i} d={`M${x} ${y}h${Math.round(3 + 19 * next())}`} opacity={.28 + .59 * next()} strokeWidth={.8 + 1.1 * next()}/>
  })
  const sand = Array.from({ length: 88 }, (_, i) => {
    const x = Math.floor(395 * next()), y = Math.floor(431 + 165 * next())
    if (x > 94 && x < 296 && y < 565) return null
    return <ellipse key={i} cx={x} cy={y} rx={.65 + 3.9 * next()} ry={.4 + next()} fill={next() > .4 ? 'currentColor' : 'inherit'} opacity={.26 + .4 * next()}/>
  })
  return { glints, sand }
}
const { glints, sand } = scatter()

export const TideCoast = memo(function TideCoast({ light }: { light: TideLight }) {
  const c = light.colors
  const id = 'coast-' + useId().replace(/:/g, '')
  const paint = (name: string) => `url(#${id}-${name})`
  return <svg className="tide-coast" data-night={light.night} aria-hidden="true" viewBox="0 80 390 520" preserveAspectRatio="none" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={`${id}-sky`} x2="0" y2="1">
        <stop stopColor={c.washTop}/><stop offset=".34" stopColor={c.air}/><stop offset=".62" stopColor={c.lowSky}/><stop offset=".87" stopColor={c.horizon}/><stop offset="1" stopColor={c.rim}/>
      </linearGradient>
      <linearGradient id={`${id}-sand`} x2=".02" y2="1">
        <stop stopColor={c.wet}/><stop offset=".26" stopColor={c.shore}/><stop offset=".57" stopColor={c.sand}/><stop offset="1" stopColor={c.floor}/>
      </linearGradient>
      <linearGradient id={`${id}-clouds`} x2="0" y2="1">
        <stop stopColor={c.cloud}/><stop offset="1" stopColor={c.cloud} stopOpacity=".3"/>
      </linearGradient>
      <radialGradient id={`${id}-haze`}><stop stopColor={c.haze}/><stop offset=".4" stopColor={c.haze} stopOpacity=".93"/><stop offset=".65" stopColor={c.haze} stopOpacity=".6"/><stop offset="1" stopColor={c.haze} stopOpacity="0"/></radialGradient>
      <linearGradient id={`${id}-sea`} x2=".04" y2="1"><stop stopColor={c.distance}/><stop offset=".16" stopColor={c.water}/><stop offset=".48" stopColor={c.swell}/><stop offset="1" stopColor={c.shallows}/></linearGradient>
      <linearGradient id={`${id}-glass`} x2=".02" y2="1"><stop stopColor={c.glass} stopOpacity="0"/><stop offset=".4" stopColor={c.glass}/><stop offset=".54" stopColor={c.surf}/><stop offset="1" stopColor={c.lip}/></linearGradient>
      <linearGradient id={`${id}-suntrail`}><stop stopColor={c.trail} stopOpacity="0"/><stop offset=".32" stopColor={c.trail} stopOpacity=".6"/><stop offset=".5" stopColor={c.shimmer}/><stop offset=".68" stopColor={c.trail} stopOpacity=".6"/><stop offset="1" stopColor={c.trail} stopOpacity="0"/></linearGradient>
      <linearGradient id={`${id}-suntrail2`} x2="0" y2="1"><stop stopColor="#ffffff"/><stop offset=".85" stopColor="#ffffff" stopOpacity="0"/></linearGradient>
      <mask id={`${id}-reflection-mask`}><rect x="0" y="238" width="390" height="114" fill={paint('suntrail2')}/></mask>
      <linearGradient id={`${id}-cape`} x2=".45" y2="1"><stop stopColor={c.cape}/><stop offset="1" stopColor={c.bluff}/></linearGradient>
      <linearGradient id={`${id}-beachLight`} x2=".3" y2="1"><stop stopColor={c.wet}/><stop offset="1" stopColor={c.shore} stopOpacity="0"/></linearGradient>
    </defs>
    <rect width="390" height="257" fill={paint('sky')}/>
    <g opacity={light.stars} fill="#f5f4dc">
      <path d="M64 96q1 6 5 6-4 0-5 6-1-6-5-6 4 0 5-6M312 110q1 5 4 5-3 0-4 5-1-5-4-5 3 0 4-5"/>
      <circle cx="104" cy="72" r="1.45"/><circle cx="39" cy="144" r="1.3"/>
      <circle cx="93" cy="136" r=".9"/><circle cx="282" cy="78" r="1.1"/>
      <circle cx="359" cy="91" r="1.45"/><circle cx="282" cy="144" r="1.15"/>
      <circle cx="337" cy="56" r="1"/><circle cx="36" cy="52" r="1.15"/>
    </g>
    <rect y="344" width="390" height="276" fill={paint('sand')}/>
    <g opacity=".74" fill={paint('clouds')}>
      <path d="M-12 77 Q-1 71 12 77 Q18 75 26 82 Q43 80 54 90 C71 89 74 96 84 96 L119 99 Q36 103 -12 99Z"/>
      <path d="M276 79 Q295 77 301 72 Q307 67 320 69 Q337 55 357 62 Q374 49 409 50 V77 Q359 78 326 77Z" opacity=".59"/>
      <path d="M290 156 Q298 151 311 153 Q324 138 341 144 Q351 133 366 136 Q377 125 403 128 L402 164 Q356 158 312 158 L269 159Z"/>
      <path d="M-10 161 Q4 153 19 158 Q34 151 47 162 Q57 159 66 167 L104 170 L-10 172Z"/>
    </g>
    <g fill={c.cloud}>
      <path d="M7 121q29 -3 60 -1l-29 2zM316 96q40 -5 86 -4v2zM288 181q23 -3 51 -2l-21 2zM12 188q17 -3 60 -1l-18 1z" opacity=".7"/>
    </g>
    <ellipse cx="195" cy="184" rx="180" ry="153" fill={paint('haze')} opacity={.86 - light.night * .48}/>
    <g>
      <path d="M-15 220 Q35 225 62 216 C75 211 90 212 101 216 Q105 217 110 219 Q121 221 129 227 L147 234 Q152 235 157 242 H-15Z" fill={c.ridge}/>
      <path d="M236 242 Q244 236 257 235 Q271 226 282 227 C302 221 314 203 330 208 Q339 209 355 201 Q381 194 399 210 V244Z" fill={c.ridge}/>
      <path d="M-14 188 Q4 191 11 199 Q33 199 47 214 Q59 212 67 217 L74 221 Q88 222 99 233 L116 239 L118 246 L-14 247Z" fill={c.hill}/>
      <path d="M298 245 L306 233 Q320 230 322 228 Q337 219 351 218 Q362 208 379 202 L401 197 V246Z" fill={c.hill}/>
      <path d="M-10 204 Q-2 204 8 211L23 215 L32 223 Q44 221 51 228 L59 230 L65 239 L89 244 H-10Z" fill={paint('cape')}/>
      <path d="M329 246 L333 237 L343 235 Q348 227 355 227 Q364 217 373 216 L384 209 L398 207 L398 245Z" fill={paint('cape')}/>
      <path d="M-5 208 Q3 200 9 207 Q20 205 22 213 Q32 210 33 219 Q46 216 47 225 L39 223 32 223 20 217 8 213Z M343 234 Q345 223 352 225 Q356 219 365 219 Q369 207 377 210 Q383 199 395 203 L395 221 L377 217 L361 226Z" fill={c.brush}/>
    </g>
    <g stroke="#517880" strokeWidth="1.8" fill="none" opacity={.85 * light.sun}>
      <path d="M66 143 Q72 142 76 148 Q79 141 86 140 M49 135 Q53 133 56 137 Q58 133 62 132"/>
    </g>
    <path fill={paint('sea')} d="M-8 241 Q140 239 195 240 Q313 239 405 241 L405 366H-8Z"/>
    <path d="M54 241 Q175 239 213 240 L317 241" stroke={c.shimmer} strokeWidth="1.6" opacity=".83" fill="none"/>
    <g mask={paint('reflection-mask')}>
      <rect x="47" y="240" width="296" height="112" fill={paint('suntrail')} opacity={.92 - light.night * .35}/>
    </g>
    <g fill={c.shimmer}>
      <path d="M119 243 Q186 240 264 243 Q186 246 119 243Z M143 247 Q199 245 250 247Q219 248 143 247 M173 251Q225 248 238 251Q207 253 173 251 M120 254l77 -1 -44 3Z"/>
      <path d="M162 258Q187 255 218 258 Q193 260 162 258Z M186 262Q206 260 247 262 Q211 265 186 262Z M166 268 Q195 265 210 268 Q192 271 166 268 M179 273L242 271 Q209 275 179 273 M135 278Q170 275 195 277Q183 280 135 278" opacity=".86"/>
    </g>
    <g className="tide-glints" stroke={c.shimmer} fill="none" opacity=".6">{glints}</g>
    <path d="M-30 283C21 291 43 275 93 285S173 282 209 285S317 273 362 285Q385 289 430 283L430 320Q372 307 317 316T205 315Q135 311 107 321Q47 325 -30 315Z" fill={c.ripple} opacity=".35"/>
    <path fill="none" stroke={c.foam} strokeWidth="1.3" d="M-20 286 Q-9 287 11 286 T58 282 M307 284 Q326 279 362 285T416 283 M45 300q28 -7 47 -2M269 303q15 -4 52 -3" opacity=".88"/>
    <path d="M-42 319 Q6 304 43 315 T137 314 Q229 309 286 321 Q344 329 431 312V365H-42Z" fill={c.wave}/>
    <path fill="none" stroke={c.foam} strokeWidth="1.6" d="M-20 314 Q4 307 42 316 T125 315 M282 322 Q319 326 363 321 T408 319" opacity=".63"/>
    <path d="M-20 387 Q40 403 91 389 T187 397 T303 387 Q366 406 406 395 L406 491 H-20Z" fill={paint('beachLight')}/>
    <g className="tide-foam">
      <path d={`${lip} V334 H-15Z`} transform="translate(0 10)" fill={c.shore} opacity=".83"/>
      <path d={`${lip} V281 H-15Z`} fill={paint('glass')}/>
      <path d={`${lip} L411 352 Q360 333 325 346 T213 344 T109 349 T-15 346 Z`} fill={c.lip} opacity=".44"/>
      <path d={lip} fill="none" stroke={c.foam} strokeWidth="3.8"/>
      <path d={lip} transform="translate(0 -5)" fill="none" stroke={c.foam} strokeWidth="1.5" opacity=".83" strokeDasharray="2 6 12 3 6 4 2 14 24 13 11 16 32 11 2 8 3 7"/>
    </g>
    <g fill={c.foam} opacity=".79" className="tide-froth">
      <path d="M-12 339 Q13 344 35 340Q24 345 3 343ZM45 343 Q76 334 94 342Q74 337 61 345Z M328 351Q369 343 401 351Q376 348 357 351Z M273 337 Q313 340 346 333 Q320 342 302 340Z"/>
      <path d="M15 351q5 1 14 0 M46 348l8-1 M65 350l12-1 M3 346l5 1 M355 356l19-2 M377 350l7 1 M332 354h10" fill="none" stroke={c.foam} strokeWidth="1.7"/>
    </g>
    <g color={c.wet} fill={c.foam} opacity={1 - light.night * .55}>{sand}</g>
    <path d="M-12 523Q44 515 82 528 Q46 522 -12 531 M298 502 Q354 485 410 491 Q347 493 298 502 M-5 594 Q77 573 155 595 Q70 585 -5 599" fill={c.foam} opacity={.6 - light.night * .46}/>
  </svg>
})

export const TideOrb = memo(function TideOrb({ light }: { light: TideLight }) {
  const c = light.colors
  const id = 'dawn-' + useId().replace(/:/g, '')
  const paint = (name: string) => `url(#${id}-${name})`
  return <svg aria-hidden="true" viewBox="-115 -115 230 230">
    <defs>
      <radialGradient id={`${id}-sunlight`}><stop stopColor="#fffffa"/><stop offset=".7" stopColor={c.disk}/><stop offset=".91" stopColor={c.disk}/><stop offset="1" stopColor={c.edge}/></radialGradient>
      <radialGradient id={`${id}-glory`}>
        <stop offset=".45" stopColor={c.halo}/><stop offset=".63" stopColor={c.halo} stopOpacity=".88"/>
        <stop offset=".76" stopColor={c.halo} stopOpacity=".46"/><stop offset="1" stopColor={c.halo} stopOpacity="0"/>
      </radialGradient>
    </defs>
    {/* One stable animation target. Changing the light never resets the breath. */}
    <g className="tide-sun">
      <circle r="103" fill={paint('glory')}/>
      <circle r="80" fill={c.halo} opacity=".25"/>
      <circle r="67" fill={c.halo} opacity=".31"/>
      <circle r="58" fill={paint('sunlight')} stroke="#fffff8" strokeWidth="1.65"/>
      <g className="tide-moon" opacity={light.moon} fill="#aac9e4">
        <path d="M-39-42A57 57 0 0 0 44 36A61 61 0 0 1-39-42Z" opacity=".42"/>
        <circle cx="-35" cy="-27" r="7.2" opacity=".32"/>
        <circle cx="-21" cy="-39" r="3.3" opacity=".42"/>
        <circle cx="31" cy="30" r="6" opacity=".36"/>
        <circle cx="41" cy="20" r="2.6" opacity=".48"/>
      </g>
    </g>
  </svg>
})
