import { database, serve } from './social.ts'
let ready: ReturnType<typeof database> | undefined
export default serve(
  () =>
    (ready ??= database().catch((e) => {
      ready = undefined
      throw e
    })),
)
