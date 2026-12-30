import type { SocialEvent } from '../src/social.ts'
export type Query = (sql: string, params?: string[]) => Promise<Record<string, unknown>[]>
export async function socialStore(query: Query, initialize = true) {
  if (initialize) {
    await query(`CREATE TABLE IF NOT EXISTS orbit_social_v5 (
 seq bigserial PRIMARY KEY,id text UNIQUE NOT NULL,author text NOT NULL,
 created bigint NOT NULL,action jsonb NOT NULL,handle text UNIQUE)`)
    await query(
      'CREATE INDEX IF NOT EXISTS orbit_social_author_time ON orbit_social_v5(author, created)',
    )
  }
  return {
    async list(after = 0) {
      const rows = await query(
        'SELECT seq,id,author,created,action FROM orbit_social_v5 WHERE seq > $1 ORDER BY seq LIMIT 300',
        [String(after)],
      )
      return {
        events: rows.map(
          (r) =>
            ({ id: r.id, author: r.author, time: Number(r.created), action: r.action }) as SocialEvent,
        ),
        cursor: Number(rows.at(-1)?.seq ?? after),
        more: rows.length === 300,
      }
    },
    async get(id: string) {
      const [row] = await query('SELECT author,action FROM orbit_social_v5 WHERE id=$1', [id])
      return row as Pick<SocialEvent, 'author' | 'action'> | undefined
    },
    async owner(name: string) {
      const [row] = await query('SELECT author FROM orbit_social_v5 WHERE handle=$1', [name])
      return row?.author
    },
    async append(e: SocialEvent) {
      const a = e.action
      const handle =
        a.type === 'profile' && (await this.owner(a.profile.name)) !== e.author ? a.profile.name : ''
      // Serialize appends so cursor order matches commit order across instances.
      const rows = await query(
        `WITH lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(475901))
 INSERT INTO orbit_social_v5(id,author,created,action,handle)
 SELECT $1,$2,$3,$4::text::jsonb,NULLIF($5,'') FROM lock ON CONFLICT DO NOTHING RETURNING id`,
        [e.id, e.author, String(e.time), JSON.stringify(a), handle],
      )
      return rows.length === 1
    },
    async recent(author: string, now: number) {
      const [r] = await query(
        'SELECT count(*) AS n FROM orbit_social_v5 WHERE author=$1 AND created>$2',
        [author, String(now - 60)],
      )
      return Number(r.n)
    },
  }
}
export type Store = Awaited<ReturnType<typeof socialStore>>
