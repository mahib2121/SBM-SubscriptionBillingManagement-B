import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../../generated/prisma/client'

const connectionString = `${process.env.DATABASE_URL}`

const adapter = new PrismaPg(
  {
    connectionString,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 15_000,
  },
  {
    onPoolError: err => console.warn('[prisma.pg] Pool error:', err.message),
    onConnectionError: err => console.warn('[prisma.pg] Connection error:', err.message),
  },
)
const prisma = new PrismaClient({
  adapter,
  transactionOptions: {
    maxWait: 10_000,
    timeout: 20_000,
  },
})

export { prisma }
