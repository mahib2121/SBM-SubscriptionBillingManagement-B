import nodemailer, { Transporter } from 'nodemailer'
import config from '../config'

export interface IMailInput {
    to: string
    subject: string
    html: string
    text?: string
    attachments?: { filename: string; content: Buffer; contentType?: string }[]
}

let transporter: Transporter | undefined

/**
 * SMTP transport from config. Without SMTP_HOST, Nodemailer's JSON transport is used:
 * nothing is sent, and the message is logged, which suits local development.
 */
const getTransporter = (): Transporter => {
    if (transporter) return transporter

    transporter = config.smtp.host
        ? nodemailer.createTransport({
              host: config.smtp.host,
              port: config.smtp.port,
              secure: config.smtp.secure,
              auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
          })
        : nodemailer.createTransport({ jsonTransport: true })

    return transporter
}

const resolveFromAddress = (): string => {
    const configured = config.smtp.from
    const smtpUser = config.smtp.user?.trim()
    // When using real SMTP (e.g. Gmail) and SMTP_FROM still holds the example/localhost placeholder,
    // use the authenticated SMTP_USER address so providers do not reject or DMARC-quarantine the message.
    if (
        config.smtp.host &&
        smtpUser &&
        smtpUser.includes('@') &&
        /@(example\.com|localhost)>?\s*$/i.test(configured)
    ) {
        return `Ledgerly Billing <${smtpUser}>`
    }
    return configured
}

/**
 * Sends one email. Throws on failure; callers that must never fail because of email
 * (API requests, billing jobs) catch the error themselves.
 * Never call this inside a database transaction.
 */
const sendMail = async (input: IMailInput) => {
    const info = await getTransporter().sendMail({ from: resolveFromAddress(), ...input })

    if (!config.smtp.host) {
        console.log(`[mailer] SMTP_HOST is not set; email to ${input.to} was not sent: "${input.subject}"`)
    }

    return { messageId: info.messageId as string }
}

export const mailer = {
    sendMail,
}
