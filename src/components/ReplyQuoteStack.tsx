import type { MessageReplyQuote } from '../types'

type ReplyQuoteStackProps = {
  quotes: MessageReplyQuote[]
  onRemove?: (messageId: string) => void
  onJump?: (messageId: string) => void
  className?: string
}

const quotePreview = (content: string) => {
  const compact = content.replace(/\s+/g, ' ').trim()
  return compact.length > 120 ? `${compact.slice(0, 120)}…` : compact
}

const ReplyQuoteStack = ({ quotes, onRemove, onJump, className = '' }: ReplyQuoteStackProps) => {
  if (!quotes.length) return null

  return (
    <div className={`reply-quote-stack ${className}`.trim()} aria-label="引用回复">
      {quotes.map((quote) => (
        <div className="reply-quote-card" key={quote.messageId}>
          <button
            type="button"
            className="reply-quote-card__body"
            onClick={() => onJump?.(quote.messageId)}
            disabled={!onJump}
            title={quote.content}
          >
            <span className="reply-quote-card__label">{quote.label}</span>
            <span className="reply-quote-card__preview">{quotePreview(quote.content)}</span>
          </button>
          {onRemove ? (
            <button
              type="button"
              className="reply-quote-card__remove"
              aria-label={`移除对 ${quote.label} 的引用`}
              onClick={() => onRemove(quote.messageId)}
            >
              ×
            </button>
          ) : null}
        </div>
      ))}
    </div>
  )
}

export default ReplyQuoteStack
