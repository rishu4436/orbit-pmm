import type { Market } from './model'
import { key, phase, route, timeLeft } from './util'

export type Rule = { id: string; kind: 'above' | 'below' | 'result'; limit: number; armed: boolean }
export type Notice = { id: string; message: string; href: string; time: number; seen: boolean }
export type Alerts = { rules: Rule[]; inbox: Notice[] }
export const eventHit = (m: Market, rule: Rule, t: number) =>
  rule.kind === 'result'
    ? ['Resolved', 'Refund'].includes(phase(m, t))
    : phase(m, t) === 'Open' &&
      (rule.kind === 'above' ? m.yesPct >= rule.limit : m.yesPct <= rule.limit)

// A one-shot alert needs a transition. Arming above an already-met threshold
// does not immediately deliver an old price as a new event.
export function checkAlerts(state: Alerts, markets: Market[], t: number) {
  const inbox: Notice[] = []
  let changed = false
  const rules: Rule[] = []
  for (const r of state.rules) {
    const m = markets.find((x) => key(x) === r.id)
    if (!m) {
      rules.push(r)
      continue
    }
    const hit = eventHit(m, r, t)
    if (r.armed && hit) {
      const label =
        r.kind === 'result'
          ? m.invalid
            ? 'Invalid · refund available'
            : timeLeft(m, t)
          : 'Yes odds ' + m.yesPct + '%'
      inbox.push({
        id: r.id + ':' + r.kind + ':' + t,
        message: label + ' · ' + m.question,
        href: route(m),
        time: t,
        seen: false,
      })
      changed = true
    } else if (r.kind !== 'result' && t >= m.closes) {
      changed = true
    } else if (!hit && !r.armed) {
      changed = true
      rules.push({ ...r, armed: true })
    } else rules.push(r)
  }
  return changed ? { rules, inbox: [...inbox, ...state.inbox].slice(0, 50) } : state
}
