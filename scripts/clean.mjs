// Build hygiene: lib/ and .client-build/ are pure build outputs. Removing
// them before each build prevents stale artifacts (e.g. deleted modules)
// from leaking into the committed lib/ and the npm pack.
import { rm } from 'node:fs/promises'

for (const path of ['lib', '.client-build']) {
  await rm(new URL(`../${path}/`, import.meta.url), { recursive: true, force: true })
}
