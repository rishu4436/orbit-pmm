import { database, serve } from '../server/social.js'
let ready: ReturnType<typeof database> | undefined
export default serve(
  () =>
    (ready ??= database().catch((e) => {
      ready = undefined
      throw e
    })),
)
