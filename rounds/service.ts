// Entry point for a single Testnet worker. HTTP probes only read in-memory state.
import { createServer } from 'node:http'
import { target } from './target.ts'
import { keeperCycle, roundStatus } from './keeper.ts'
import { escrowCycle, escrowStatus } from './escrow.ts'
import { orderCycle, orderStatus } from './orders.ts'
import { schedule } from './schedule.ts'

const startedAt = Date.now()
let stopping = false
let nextReport = 0
function job(work: () => Promise<void>, interval: () => number) {
  const state = {
    running: false,
    heartbeat: startedAt,
    lastSuccess: null as number | null,
    cycles: 0,
    failures: 0,
    consecutiveFailures: 0,
    nextRun: null as number | null,
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  async function run() {
    if (stopping || state.running) return
    state.running = true
    state.nextRun = null
    state.heartbeat = Date.now()
    try {
      await work()
      state.consecutiveFailures = 0
      state.lastSuccess = Date.now()
    } catch (err) {
      state.failures++
      state.consecutiveFailures++
      console.error(
        work.name,
        'cycle failed. Retrying.',
        state.consecutiveFailures,
        err instanceof Error ? err.message.split('\n')[0].slice(0, 160) : 'RPC error',
      )
    } finally {
      state.running = false
      state.heartbeat = Date.now()
      state.cycles++
      const report = status()
      if (report.state === 'ready' && Date.now() >= nextReport) {
        nextReport = Date.now() + 180_000
        console.log(
          'Orbit heartbeat',
          JSON.stringify({
            at: report.heartbeat,
            ledger: report.escrow.scannedThrough,
            remaining: report.escrow.remainingLedgers,
            pending: report.escrow.pending,
            lastRoundSync: report.rounds.lastLedgerTime,
            funded: report.rounds.funded,
            cycles: Object.values(report.jobs).map((job) => job.cycles),
            orders: report.orders,
          }),
        )
      }
      const seconds = state.consecutiveFailures
        ? Math.min(interval(), 30, 5 * 2 ** Math.min(3, state.consecutiveFailures - 1))
        : interval()
      if (!stopping) {
        state.nextRun = Date.now() + seconds * 1000
        timer = setTimeout(run, seconds * 1000)
      }
    }
  }
  return { state, run, stop: () => clearTimeout(timer) }
}
const rounds = job(keeperCycle, () =>
  Math.min(60, schedule(Math.floor(Date.now() / 1000), target.period).sleep),
)
const escrow = job(escrowCycle, () => (escrowStatus().remainingLedgers > 0 ? 2 : 30))
const orders = target.version === 3 ? job(orderCycle, () => 10) : null
function status() {
  const jobs = {
    rounds: rounds.state,
    escrow: escrow.state,
    ...(orders ? { orders: orders.state } : {}),
  }
  const states = Object.values(jobs)
  const now = Date.now()
  const alive = !stopping && states.every((job) => now - job.heartbeat < 300_000)
  const state = !alive
    ? 'stalled'
    : states.some((job) => job.consecutiveFailures > 0)
      ? 'retrying'
      : states.every((job) => job.lastSuccess !== null)
        ? 'ready'
        : 'starting'
  return {
    alive,
    state,
    network: 'Stellar Testnet',
    contract: target.manifest.contractId,
    startedAt,
    uptimeSeconds: Math.floor((now - startedAt) / 1000),
    heartbeat: Math.max(...states.map((j) => j.heartbeat)),
    jobs,
    rounds: roundStatus(),
    escrow: escrowStatus(),
    orders: orders ? orderStatus() : undefined,
  }
}

const port = Number(process.env.PORT || 3000)
const http = createServer((request, response) => {
  if (!['GET', 'HEAD'].includes(request.method ?? '')) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  const route = request.url?.split('?')[0]
  if (!route || !['/', '/health', '/healthz', '/status', '/ready'].includes(route)) {
    response.writeHead(404).end()
    return
  }
  const snapshot = status()
  const ok = route === '/status' || (route === '/ready' ? snapshot.state === 'ready' : snapshot.alive)
  response.writeHead(ok ? 200 : 503, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(snapshot))
})

http.listen(port, '0.0.0.0', () => {
  console.log('Orbit worker listening on', port)
  void rounds.run()
  void escrow.run()
  void orders?.run()
})
function stop() {
  stopping = true
  rounds.stop()
  escrow.stop()
  orders?.stop()
  http.close()
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
