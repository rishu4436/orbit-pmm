import { serve, database } from './social.ts'
import { socialStore } from './store.ts'
async function start() {
  if (process.env.DATABASE_URL) return database()
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite(process.env.ORBIT_SOCIAL_STORE || '.local/orbit-social')
  return socialStore(async (q, p) => (await db.query<Record<string, unknown>>(q, p)).rows)
}
let ready: ReturnType<typeof start> | undefined
export const local = serve(
  () =>
    (ready ??= start().catch((e) => {
      ready = undefined
      throw e
    })),
  true,
)
