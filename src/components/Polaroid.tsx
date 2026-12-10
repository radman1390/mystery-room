export default function Polaroid({ caption }: { caption?: string }) {
  return (
    <figure className="polaroid">
      <div className="polaroid-photo">
        <svg viewBox="0 0 420 470" role="img" aria-label={caption ?? 'عکسِ اتاق کار'}>
          <defs>
            <linearGradient id="roomWall" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#2a201a" />
              <stop offset="0.55" stopColor="#171210" />
              <stop offset="1" stopColor="#0b0908" />
            </linearGradient>
            <radialGradient id="lampGlow" cx="26%" cy="58%" r="62%">
              <stop offset="0" stopColor="#f3cf95" stopOpacity="0.95" />
              <stop offset="0.35" stopColor="#b0783a" stopOpacity="0.45" />
              <stop offset="1" stopColor="#0a0807" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#1b2b33" />
              <stop offset="1" stopColor="#0a1216" />
            </linearGradient>
            <filter id="blur6">
              <feGaussianBlur stdDeviation="6" />
            </filter>
            <filter id="blur2">
              <feGaussianBlur stdDeviation="1.6" />
            </filter>
            <radialGradient id="vignette" cx="50%" cy="48%" r="72%">
              <stop offset="0.45" stopColor="#000" stopOpacity="0" />
              <stop offset="1" stopColor="#000" stopOpacity="0.85" />
            </radialGradient>
          </defs>

          <rect width="420" height="470" fill="url(#roomWall)" />

          {/* پنجره و برف */}
          <g>
            <rect x="252" y="46" width="132" height="188" rx="3" fill="url(#glass)" />
            <rect
              x="252"
              y="46"
              width="132"
              height="188"
              rx="3"
              fill="none"
              stroke="#3b2b20"
              strokeWidth="3"
            />
            <line x1="318" y1="46" x2="318" y2="234" stroke="#3b2b20" strokeWidth="3" />
            <line x1="252" y1="140" x2="384" y2="140" stroke="#3b2b20" strokeWidth="3" />
            {[
              [266, 70],
              [292, 92],
              [340, 66],
              [362, 110],
              [276, 122],
              [332, 158],
              [300, 180],
              [366, 168],
              [286, 206],
              [352, 212],
              [312, 210],
              [370, 82],
            ].map(([cx, cy], index) => (
              <circle
                key={index}
                cx={cx}
                cy={cy}
                r={index % 3 === 0 ? 2.4 : 1.6}
                fill="#dfe9ee"
                opacity={0.55}
              />
            ))}
            {/* انعکاسِ سایه در شیشه */}
            <ellipse
              cx="286"
              cy="176"
              rx="20"
              ry="44"
              fill="#05070a"
              opacity="0.75"
              filter="url(#blur6)"
            />
            <path
              d="M270 150 q16 -22 34 -2 q8 30 2 60 l-36 0 q-6 -34 0 -58 z"
              fill="#04060a"
              opacity="0.55"
              filter="url(#blur2)"
            />
          </g>

          {/* ساعتِ دیوار */}
          <g>
            <circle cx="86" cy="92" r="34" fill="#1b1512" stroke="#43301f" strokeWidth="2" />
            <circle cx="86" cy="92" r="26" fill="#0e0b09" />
            {[0, 90, 180, 270].map((angle) => (
              <line
                key={angle}
                x1="86"
                y1="68"
                x2="86"
                y2="73"
                stroke="#a98a63"
                strokeWidth="1.6"
                transform={`rotate(${angle} 86 92)`}
              />
            ))}
            <line
              x1="86"
              y1="92"
              x2="86"
              y2="76"
              stroke="#d9b98a"
              strokeWidth="3"
              strokeLinecap="round"
              transform="rotate(302 86 92)"
            />
            <line
              x1="86"
              y1="92"
              x2="86"
              y2="70"
              stroke="#e7cba0"
              strokeWidth="2"
              strokeLinecap="round"
              transform="rotate(24 86 92)"
            />
            <circle cx="86" cy="92" r="2.4" fill="#e7cba0" />
          </g>

          {/* قفسه با پایهٔ خالیِ مجسمه */}
          <g>
            <rect x="20" y="150" width="118" height="7" fill="#33241a" />
            <rect x="28" y="106" width="12" height="44" fill="#2a1d15" opacity="0.8" />
            <rect x="92" y="120" width="9" height="30" fill="#2a1d15" opacity="0.8" />
            <ellipse cx="70" cy="148" rx="21" ry="5" fill="#3d2a1c" />
            <ellipse cx="70" cy="147" rx="14" ry="3" fill="#241a13" />
            <ellipse
              cx="70"
              cy="147"
              rx="26"
              ry="7"
              fill="#6b5237"
              opacity="0.25"
              filter="url(#blur2)"
            />
          </g>

          {/* نورِ چراغ */}
          <ellipse cx="118" cy="330" rx="150" ry="120" fill="url(#lampGlow)" />

          {/* میز */}
          <path d="M18 322 H402 V352 H18 Z" fill="#3a2718" />
          <path d="M18 352 H402 V366 H18 Z" fill="#20150e" />

          {/* چراغ رومیزی */}
          <g>
            <path d="M104 318 L132 274 L160 318 Z" fill="#c8965a" opacity="0.55" />
            <path d="M112 316 L132 282 L152 316 Z" fill="#e6bd80" opacity="0.8" />
            <rect x="129" y="316" width="6" height="10" fill="#5a4026" />
            <ellipse cx="132" cy="327" rx="22" ry="5" fill="#5a4026" />
          </g>

          {/* دستگاهِ نوار */}
          <g>
            <rect x="176" y="286" width="122" height="36" rx="3" fill="#2a231d" stroke="#4a3728" />
            <circle cx="204" cy="304" r="11" fill="#0d0b09" stroke="#6b543c" />
            <circle cx="204" cy="304" r="3" fill="#8c6f4b" />
            <circle cx="246" cy="304" r="11" fill="#0d0b09" stroke="#6b543c" />
            <circle cx="246" cy="304" r="3" fill="#8c6f4b" />
            <rect x="266" y="294" width="20" height="16" rx="1" fill="#e8dcc4" opacity="0.75" />
            <text
              x="276"
              y="306"
              textAnchor="middle"
              fontSize="9"
              fill="#241a12"
              fontFamily="Vazirmatn, sans-serif"
            >
              ۱۲
            </text>
          </g>

          {/* پاکتِ کاغذ روی میز */}
          <g transform="rotate(-7 332 310)">
            <rect x="306" y="298" width="62" height="24" rx="1" fill="#d9cbb0" opacity="0.82" />
            <line x1="312" y1="306" x2="362" y2="306" stroke="#8a7a5d" strokeWidth="1.2" />
            <line x1="312" y1="312" x2="352" y2="312" stroke="#8a7a5d" strokeWidth="1.2" />
          </g>

          {/* فنجان چای */}
          <g>
            <ellipse cx="346" cy="340" rx="15" ry="4" fill="#1a120c" />
            <path d="M333 328 h24 v8 a12 6 0 0 1 -24 0 z" fill="#4b3826" />
            <path d="M337 329 h16 v3 h-16 z" fill="#2c2016" />
            <path
              d="M344 318 q4 -8 0 -14"
              stroke="#c9b79c"
              strokeWidth="1.4"
              fill="none"
              opacity="0.4"
            />
          </g>

          {/* سایهٔ آدم در قاب */}
          <ellipse cx="286" cy="300" rx="30" ry="70" fill="#050403" opacity="0.5" filter="url(#blur6)" />

          <rect width="420" height="470" fill="url(#vignette)" />
        </svg>
      </div>
      <figcaption>
        <span className="polaroid-caption">{caption}</span>
        <span className="polaroid-meta">پولاروید · عمارت کاج · ۲۲:۰۴</span>
      </figcaption>
    </figure>
  )
}
