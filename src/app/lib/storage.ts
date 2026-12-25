import { get, put } from '@vercel/blob'
import config from '../config'

/**
 * Private file storage on Vercel Blob. Files are never public: the API reads them and
 * streams them to a user it has already authorised.
 *
 * Credentials come from the environment (see config.blob). Callers check
 * `storage.isEnabled()` first and fall back to not storing when it is false.
 * Never call these inside a database transaction.
 */

const isEnabled = () => config.blob.enabled

/**
 * Saves a file at `pathname`. Writing the same pathname again replaces it, so the caller
 * must only reuse a pathname for content that does not change.
 */
const putFile = async (pathname: string, body: Buffer, contentType: string) => {
    const blob = await put(pathname, body, {
        access: 'private',
        contentType,
        addRandomSuffix: false,
        allowOverwrite: true,
    })
    return { pathname: blob.pathname }
}

/** Reads a whole file, or returns null when nothing is stored at `pathname`. */
const getFile = async (pathname: string): Promise<Buffer | null> => {
    const file = await get(pathname, { access: 'private' })
    if (!file || file.statusCode !== 200) return null
    return Buffer.from(await new Response(file.stream).arrayBuffer())
}

export const storage = {
    isEnabled,
    putFile,
    getFile,
}
