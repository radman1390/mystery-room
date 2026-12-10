import type { Fragment, FragmentBlock } from '../types'
import Polaroid from './Polaroid'

function Block({ block }: { block: FragmentBlock }) {
  switch (block.t) {
    case 'log':
      return (
        <div className="log-row">
          <span className="log-label" dir="ltr">
            {block.label}
          </span>
          <p>{block.text}</p>
        </div>
      )
    case 'quote':
      return <blockquote className="secret-quote">{block.text}</blockquote>
    case 'fact':
      return (
        <div className="fact-row">
          <span className="fact-label">{block.label}</span>
          <p>{block.text}</p>
        </div>
      )
    case 'note':
      return <p className="secret-note">{block.text}</p>
    default:
      return <p className="secret-para">{block.text}</p>
  }
}

interface Props {
  fragments: Fragment[]
  variant?: 'full' | 'compact'
}

export default function SecretCard({ fragments, variant = 'full' }: Props) {
  if (fragments.length === 0) {
    return <p className="muted">کارتی برای تو ثبت نشده است.</p>
  }
  return (
    <div className={`secret ${variant === 'compact' ? 'is-compact' : ''}`}>
      {fragments.map((fragment, index) => (
        <article className="secret-sheet" key={fragment.id}>
          <span className="secret-stamp" aria-hidden="true">
            محرمانه
          </span>
          <header className="secret-head">
            <span className="kicker">{fragment.eyebrow}</span>
            <h2>{fragment.title}</h2>
            {fragment.holder && <span className="secret-holder">{fragment.holder}</span>}
          </header>

          <div className="secret-notice">
            این کارت فقط برای توست. بخوانش و بعد برو حرف بزن — لازم نیست همه‌چیز را
            یک‌جا تعریف کنی.
          </div>

          {fragment.intro && <p className="secret-intro">{fragment.intro}</p>}
          {fragment.image === 'polaroid' && <Polaroid caption={fragment.imageCaption} />}

          <div className="secret-blocks">
            {fragment.blocks.map((block, blockIndex) => (
              <Block key={blockIndex} block={block} />
            ))}
          </div>

          {fragment.closing && <p className="secret-closing">{fragment.closing}</p>}
          {index < fragments.length - 1 && <div className="secret-divider" aria-hidden="true" />}
        </article>
      ))}
    </div>
  )
}
