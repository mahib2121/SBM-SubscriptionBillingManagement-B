import { Application } from 'express'
import { AddressInfo } from 'net'
import { Server } from 'http'

/** Starts an Express app on a free port. Use with fetch, then call close(). */
export const startServer = async (app: Application) => {
    const server: Server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s))
    })
    const { port } = server.address() as AddressInfo
    return {
        baseUrl: `https://ledgerly-express-backend.vercel.app`,
        close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
    }
}
