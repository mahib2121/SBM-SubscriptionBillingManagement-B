// Runs before every integration test file, before any app code is imported.
// Integration tests must never touch the real database, so this stops the run
// unless TEST_DATABASE_URL is set and differs from DATABASE_URL.
import dotenv from 'dotenv'

dotenv.config({ quiet: true })

const testUrl = process.env.TEST_DATABASE_URL?.trim()

if (!testUrl) {
    throw new Error('TEST_DATABASE_URL is not set. Integration tests never run against DATABASE_URL.')
}

if (testUrl === process.env.DATABASE_URL?.trim()) {
    throw new Error('TEST_DATABASE_URL must point to a different database than DATABASE_URL.')
}

// src/app/lib/prisma.ts reads DATABASE_URL when it is first imported; dotenv never overrides it.
process.env.DATABASE_URL = testUrl
