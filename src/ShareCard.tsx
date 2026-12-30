import { linkBase, device, native, origin } from './mobile'
import { useEffect, useRef, useState } from 'react'
import { Download, Share2 } from 'lucide-react'
import { CopyButton, Dialog } from './visual'
import { useSocial } from './SocialContext'
import type { Story } from './social'
import { marketPnl } from './social'
import { title } from './discovery'
import { money, fmt, stamp } from './util'
export function ShareCard({ story, close }: { story: Story; close: () => void }) {
  const { n, name } = useSocial(),
    m = n.markets.get(story.market)!
  const ref = useRef<HTMLCanvasElement>(null)
  const url = linkBase + '#feed/post/' + story.id
  const [img, set] = useState<File>()
  const who = name(story.author),
    text = title(m),
    result = marketPnl(n, story.author, m)
  const side = story.yes ? 'YES' : 'NO'
  const entry = story.trade?.face ? (100 * story.trade.amount) / story.trade.face : null
  const summary = who + ' · ' + side + ' — ' + text
  useEffect(() => {
    const c = ref.current!,
      ctx = c.getContext('2d')!
    const bg = ctx.createLinearGradient(0, 0, 1200, 740)
    bg.addColorStop(0, '#101019')
    bg.addColorStop(1, '#33234f')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 1200, 740)
    ctx.strokeStyle = '#bb9eff35'
    ctx.lineWidth = 2
    for (let i = 0; i < 9; i++) {
      ctx.beginPath()
      ctx.ellipse(1110, 52, 220 + i * 28, 29 + i * 17, -0.6, 0, Math.PI * 2)
      ctx.stroke()
    }
    const line = (value: string, x: number, y: number, size: number, color = '#ffffff', max = 1090) => {
      ctx.fillStyle = color
      ctx.font = '650 ' + size + 'px Inter, sans-serif'
      ctx.fillText(value, x, y, max)
    }
    line('◉  Orbit   /   Stellar Testnet', 58, 82, 34, '#cab3ff')
    line(who, 58, 153, 30, '#ffffff', 665)
    line(stamp(story.time), 756, 153, 25, '#c3bbd4', 375)
    let row = '',
      y = 245
    const words = text.split(/\s+/)
    ctx.font = '650 51px Inter, sans-serif'
    for (const word of words) {
      if (row && ctx.measureText(row + ' ' + word).width > 1060 && y < 415) {
        line(row, 58, y, 51)
        row = ''
        y += 56
      }
      row += (row ? ' ' : '') + word
    }
    line(row, 58, y, 51)
    line(side, 58, 546, 80, story.yes ? '#54ddaf' : '#ff8397')
    line(
      story.trade
        ? money(story.trade.amount) + '  ·  ' + fmt(entry!, 2) + '% entry cost'
        : 'Signed forecast',
      300,
      537,
      38,
      '#e8dfff',
      820,
    )
    line(
      m.invalid ? 'Voided' : m.result ? 'Result · ' + m.result.toUpperCase() : 'Awaiting result',
      58,
      625,
      31,
      '#d5c6f9',
    )
    if (result !== null) line('Market realized P&L  ' + money(result), 570, 625, 28, '#eee8ff', 560)
    line(
      story.trade ? 'Verified fill · ' + story.trade.hash.slice(0, 12) + '…' : 'Wallet-signed opinion',
      58,
      693,
      25,
      '#bcbaca',
    )
    line(new URL(origin).host, 850, 693, 25, '#c8abff', 299)
    c.toBlob((b) => {
      if (b) set(new File([b], 'orbit-prediction.png', { type: 'image/png' }))
    })
  }, [story, who, text, result, m, entry, side])
  function download() {
    if (native && ref.current) {
      void device
        .shareCard({ png: ref.current.toDataURL('image/png').split(',')[1], text: summary + ' ' + url })
        .catch(() => window.alert('Could not share this image.'))
      return
    }
    if (!img) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(img)
    a.download = img.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 3000)
  }
  return (
    <Dialog title="Share prediction" close={close}>
      <canvas className="predictionPng" width={1200} height={740} ref={ref} aria-label={summary} />
      <div className="shareTools">
        <button className="primary" disabled={!img} onClick={download}>
          {native ? (
            <>
              <Share2 size={16} /> Share card
            </>
          ) : (
            <>
              <Download size={16} /> Save card
            </>
          )}
        </button>
        <CopyButton text={url} />
        {!native && img && navigator.canShare?.({ files: [img] }) && (
          <button
            className="ghost"
            onClick={() => navigator.share({ files: [img], text: summary + ' ' + url }).catch(() => {})}
          >
            <Share2 size={16} /> Share
          </button>
        )}
        <a
          className="ghost"
          target="_blank"
          rel="noreferrer"
          href={'https://x.com/intent/post?' + new URLSearchParams({ url, text: summary })}
        >
          X
        </a>
        <a
          className="ghost"
          target="_blank"
          rel="noreferrer"
          href={'https://t.me/share/url?' + new URLSearchParams({ url, text: summary })}
        >
          Telegram
        </a>
      </div>
    </Dialog>
  )
}
