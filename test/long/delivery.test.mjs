// Exercise the same invariants as CI across real heartbeats and an unmodified lease.
process.env.CETE_LONG_TEST = '1'
await import('../delivery-recovery.test.mjs')
