import 'dotenv/config'
import { PgBoss } from 'pg-boss'
import { prisma } from './app/lib/prisma'
import { BillingService } from './app/module/billing/billing.service'

export const BILLING_SWEEP_QUEUE = 'billing.hourly-sweep'
export const BILLING_SWEEP_CRON = '0 * * * *'

export const startBillingWorker = async () => {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to start the pg-boss billing worker')
  }

  const boss = new PgBoss(connectionString)
  boss.on('error', err => console.error('[pg-boss] Worker error:', err))

  await boss.start()

  const existingQueue = await boss.getQueue(BILLING_SWEEP_QUEUE)
  if (!existingQueue) {
    await boss.createQueue(BILLING_SWEEP_QUEUE)
  }

  await boss.work(BILLING_SWEEP_QUEUE, async () => {
    const startedAt = new Date().toISOString()
    console.log(`[worker] Running ${BILLING_SWEEP_QUEUE} at ${startedAt}`)
    const results = await BillingService.runForAllActiveMerchants()
    const merchantCount = Object.keys(results).length
    console.log(`[worker] Completed ${BILLING_SWEEP_QUEUE} across ${merchantCount} active merchant(s)`)
  })

  await boss.schedule(BILLING_SWEEP_QUEUE, BILLING_SWEEP_CRON)
  console.log(`[worker] Scheduled ${BILLING_SWEEP_QUEUE} (${BILLING_SWEEP_CRON})`)

  return boss
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  /worker\.(ts|js)$/i.test(process.argv[1])

if (isDirectExecution) {
  let bossInstance: PgBoss | null = null

  startBillingWorker()
    .then(boss => {
      bossInstance = boss
    })
    .catch(async err => {
      console.error('[worker] Failed to start billing worker:', err)
      await prisma.$disconnect()
      process.exit(1)
    })

  const shutdown = async (signal: string) => {
    console.log(`[worker] Received ${signal}, shutting down gracefully...`)
    try {
      if (bossInstance) await bossInstance.stop()
      await prisma.$disconnect()
    } finally {
      process.exit(0)
    }
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}
