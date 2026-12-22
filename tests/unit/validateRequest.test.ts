import express, { Request, Response } from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AppError } from '../../src/app/errors/AppError'
import { globalErrorHandler } from '../../src/app/middleware/globalErrorHandler'
import { validateRequest } from '../../src/app/middleware/validateRequest'
import { startServer } from '../helpers/httpServer'

const app = express()
app.use(express.json())

// Body-only form, as auth uses it.
app.post('/body', validateRequest(z.object({ name: z.string().trim().min(1) })), (req: Request, res: Response) => {
    res.json(req.body)
})

// Params and query form.
app.get(
    '/items/:id',
    validateRequest({
        params: z.object({ id: z.string().min(3) }),
        query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
    }),
    (req: Request, res: Response) => {
        res.json({ id: req.params.id, query: req.query })
    },
)

app.get('/coded-error', () => {
    throw new AppError(422, 'Plan is not active', 'PLAN_INACTIVE')
})

app.use(globalErrorHandler)

let server: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
    server = await startServer(app)
})
afterAll(async () => {
    await server.close()
})

describe('validateRequest', () => {
    it('still validates and parses a body schema (auth form)', async () => {
        const ok = await fetch(`${server.baseUrl}/body`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: '  Rahim  ' }),
        })
        expect(ok.status).toBe(200)
        expect(await ok.json()).toEqual({ name: 'Rahim' })

        const bad = await fetch(`${server.baseUrl}/body`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
        })
        expect(bad.status).toBe(400)
    })

    it('validates params and replaces query with the parsed value', async () => {
        const ok = await fetch(`${server.baseUrl}/items/abc?page=3`)
        expect(ok.status).toBe(200)
        expect(await ok.json()).toEqual({ id: 'abc', query: { page: 3 } })

        const defaulted = await fetch(`${server.baseUrl}/items/abc`)
        expect(await defaulted.json()).toEqual({ id: 'abc', query: { page: 1 } })
    })

    it('rejects bad params and bad query with 400', async () => {
        expect((await fetch(`${server.baseUrl}/items/ab`)).status).toBe(400)
        expect((await fetch(`${server.baseUrl}/items/abc?page=0`)).status).toBe(400)
    })
})

describe('globalErrorHandler', () => {
    it('returns the AppError code', async () => {
        const res = await fetch(`${server.baseUrl}/coded-error`)
        expect(res.status).toBe(422)
        const body = await res.json()
        expect(body).toMatchObject({ success: false, statusCode: 422, code: 'PLAN_INACTIVE', message: 'Plan is not active' })
    })
})
