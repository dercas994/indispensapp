/**
 * Il barattolo sbadato, mascotte di Indispensapp, con le sue facce.
 * Disegnato in SVG così si colora e si anima senza immagini.
 */
export type Mood = 'felice' | 'sbadato' | 'preoccupato' | 'panico' | 'festa' | 'sonno' | 'saluta'

export default function Mascot({ mood = 'sbadato', size = 120, className = '' }: { mood?: Mood; size?: number; className?: string }) {
  return (
    <svg className={'mascot ' + className} width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      {/* ombra */}
      <ellipse cx="60" cy="112" rx="30" ry="4" fill="#2B2A4C" opacity=".08" />
      {/* braccino che saluta */}
      {mood === 'saluta' && (
        <g className="mascot-arm">
          <path d="M92 66 C104 58 106 46 102 38" fill="none" stroke="#2BB673" strokeWidth="7" strokeLinecap="round" />
          <circle cx="102" cy="36" r="6" fill="#47CC8A" />
        </g>
      )}
      {mood === 'festa' && (
        <g>
          <path d="M14 30 l6 4 M106 26 l-5 6 M20 14 l2 6 M98 12 l-3 6" stroke="#FFB938" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="12" cy="48" r="3" fill="#FF6B4A" /><circle cx="110" cy="46" r="3" fill="#7C8CFF" /><circle cx="28" cy="6" r="2.5" fill="#2BB673" />
        </g>
      )}
      {/* coperchio */}
      <rect x="33" y="14" width="54" height="16" rx="6" fill="#FF6B4A" />
      <rect x="33" y="14" width="54" height="6" rx="3" fill="#FF8D72" />
      {/* barattolo */}
      <path d="M31 34c0-3 2-5 5-5h48c3 0 5 2 5 5v8c6 4 9 10 9 17v31c0 10-8 18-18 18H40c-10 0-18-8-18-18V59c0-7 3-13 9-17z" fill="#2BB673" />
      <path d="M34 48h52c5 3 8 8 8 13v27c0 8-6 14-14 14H40c-8 0-14-6-14-14V61c0-5 3-10 8-13z" fill="#47CC8A" />
      {/* etichetta */}
      <rect x="35" y="76" width="50" height="20" rx="6" fill="#FFFDF8" />
      <rect x="41" y="82" width="26" height="3.5" rx="1.75" fill="#2B2A4C" opacity=".2" />
      <rect x="41" y="88" width="17" height="3.5" rx="1.75" fill="#FF6B4A" opacity=".7" />
      <Face mood={mood} />
      {mood === 'preoccupato' || mood === 'panico' ? (
        <path className="mascot-drop" d="M93 40 c3 5 5 8 5 10 a5 5 0 0 1 -10 0 c0 -2 2 -5 5 -10z" fill="#7CC7FF" />
      ) : null}
      {mood === 'sonno' && <text x="90" y="30" fontSize="14" fontWeight="700" fill="#7C8CFF" fontFamily="Fredoka, sans-serif">z<tspan fontSize="10" dy="-6">z</tspan></text>}
      {mood === 'sbadato' && <path d="M96 14c0-6 5-10 10-10s10 4 10 9c0 7-8 7-8 13" fill="none" stroke="#FFB938" strokeWidth="4.5" strokeLinecap="round" transform="translate(-8 2) scale(.9)" />}
    </svg>
  )
}

function Face({ mood }: { mood: Mood }) {
  const ink = '#2B2A4C'
  // occhi
  let eyes
  switch (mood) {
    case 'festa':
      eyes = <g fill="none" stroke={ink} strokeWidth="3.5" strokeLinecap="round"><path d="M42 61q6-7 12 0" /><path d="M66 61q6-7 12 0" /></g>
      break
    case 'sonno':
      eyes = <g fill="none" stroke={ink} strokeWidth="3.5" strokeLinecap="round"><path d="M42 61q6 5 12 0" /><path d="M66 61q6 5 12 0" /></g>
      break
    case 'panico':
      eyes = <g><circle cx="48" cy="60" r="10" fill="#fff" /><circle cx="72" cy="60" r="10" fill="#fff" /><circle cx="48" cy="60" r="3.5" fill={ink} /><circle cx="72" cy="60" r="3.5" fill={ink} /></g>
      break
    default: {
      // sbadato: guardano in direzioni diverse; felice/saluta: in alto; preoccupato: al centro
      const [l, r] = mood === 'sbadato' ? [[-3, -3], [3, 3]] : mood === 'preoccupato' ? [[1, 1], [-1, 1]] : [[1, -3], [1, -3]]
      eyes = <g>
        <circle cx="48" cy="60" r="8.5" fill="#fff" /><circle cx="72" cy="60" r="8.5" fill="#fff" />
        <circle cx={48 + l[0]} cy={60 + l[1]} r="4" fill={ink} /><circle cx={72 + r[0]} cy={60 + r[1]} r="4" fill={ink} />
        <circle cx={46.5 + l[0]} cy={58.5 + l[1]} r="1.3" fill="#fff" /><circle cx={70.5 + r[0]} cy={58.5 + r[1]} r="1.3" fill="#fff" />
      </g>
    }
  }
  // sopracciglia
  const brows = mood === 'preoccupato' || mood === 'panico'
    ? <g stroke={ink} strokeWidth="3" strokeLinecap="round"><path d="M41 47l11 3" /><path d="M79 47l-11 3" /></g>
    : null
  // bocca (sotto gli occhi, sopra l'etichetta)
  const mouth = {
    felice: <path d="M54 70q6 5 12 0" />,
    saluta: <path d="M53 69q7 7 14 0" />,
    festa: <path d="M52 68q8 9 16 0z" fill="#FF6B4A" />,
    sbadato: <ellipse cx="60" cy="71" rx="2.6" ry="2" fill={ink} />,
    preoccupato: <path d="M53 72q3.5-3 7 0t7 0" />,
    panico: <ellipse cx="60" cy="72" rx="4" ry="3.2" fill={ink} />,
    sonno: <path d="M57 71h6" />,
  }[mood]
  return <g>{eyes}{brows}<g fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round">{mouth}</g></g>
}
