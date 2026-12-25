import config from "../../config";
import { prisma } from "../../lib/prisma";
import { mailer } from "../../lib/mailer";
import { getNow } from "../../utils/clock";
import type { PaymentReceiptJob } from "./payment.interface";

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });

/**
 * Best-effort receipt delivery. Called only after the settlement transaction commits.
 * It never throws into the webhook handler and never changes payment/invoice state.
 */
export async function deliverPaymentReceipt(job: PaymentReceiptJob): Promise<void> {
  try {
    const [notification, payment] = await Promise.all([
      prisma.notification.findFirst({
        where: { id: job.notificationId, merchantId: job.merchantId, status: "QUEUED" },
      }),
      prisma.payment.findFirst({
        where: { id: job.paymentId, merchantId: job.merchantId },
        include: { invoice: true },
      }),
    ]);
    if (!notification || !payment) return;

    const email = payment.invoice.billToEmail.trim();
    if (!email) {
      await prisma.notification.updateMany({
        where: { id: notification.id, merchantId: job.merchantId, status: "QUEUED" },
        data: { status: "FAILED", error: "NO_RECIPIENT" },
      });
      return;
    }

    if (!config.smtp.host) {
      // Never mark an unsent receipt as SENT when no SMTP transport is configured.
      await prisma.notification.updateMany({
        where: { id: notification.id, merchantId: job.merchantId, status: "QUEUED" },
        data: { status: "FAILED", error: "SMTP_NOT_CONFIGURED" },
      });
      return;
    }

    const amount = `${payment.currency.trim()} ${payment.amount.toFixed(2)}`;
    const invoiceNumber = payment.invoice.number;
    const subject = `Payment receipt for invoice ${invoiceNumber}`;
    const text =
      `Hello ${payment.invoice.billToName},\n\n` +
      `We received your payment of ${amount} for invoice ${invoiceNumber}.\n` +
      `Payment reference: ${payment.id}\n\nThank you.`;
    const html =
      `<p>Hello ${escapeHtml(payment.invoice.billToName)},</p>` +
      `<p>We received your payment of <strong>${escapeHtml(amount)}</strong> for invoice ` +
      `<strong>${escapeHtml(invoiceNumber)}</strong>.</p>` +
      `<p>Payment reference: ${escapeHtml(payment.id)}</p>`;

    try {
      await mailer.sendMail({ to: email, subject, text, html });
      const sentAt = await getNow(job.merchantId);
      await prisma.notification.updateMany({
        where: { id: notification.id, merchantId: job.merchantId, status: "QUEUED" },
        data: { status: "SENT", sentAt, error: null },
      });
    } catch {
      // Do not expose SMTP details or fail the already-committed payment.
      await prisma.notification.updateMany({
        where: { id: notification.id, merchantId: job.merchantId, status: "QUEUED" },
        data: { status: "FAILED", error: "EMAIL_SEND_FAILED" },
      });
    }
  } catch {
    // Receipt is best effort; settlement has already committed.
  }
}
