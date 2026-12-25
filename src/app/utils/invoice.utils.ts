import { Prisma } from "@prisma/client";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import { formatInTimeZone } from "date-fns-tz";
import nodemailer, { type Transporter } from "nodemailer";
import { createElement as h } from "react";
import type { InvoiceWithLines, LineInput, Money, Party } from "./invoice.interface";

/* ---------------------------------- Money ---------------------------------- */

const D = Prisma.Decimal;

const round = (v: Money) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);

/** vatRate is a percentage (15 = 15%). VAT is calculated once, on the subtotal. */
export function calculateTotals(lines: LineInput[], vatRate: string | number | Money) {
  const items = lines.map((l, position) => {
    const unitAmount = round(new D(l.unitAmount));
    return {
      position,
      description: l.description,
      quantity: l.quantity,
      unitAmount,
      amount: unitAmount.mul(l.quantity),
    };
  });
  const subtotal = items.reduce((sum, i) => sum.add(i.amount), new D(0));
  const vatAmount = round(subtotal.mul(vatRate).div(100));
  return { items, subtotal, vatAmount, total: subtotal.add(vatAmount) };
}

/* ----------------------------------- PDF ----------------------------------- */

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica", color: "#111" },
  row: { flexDirection: "row" },
  between: { flexDirection: "row", justifyContent: "space-between", marginBottom: 24 },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", marginBottom: 6 },
  bold: { fontFamily: "Helvetica-Bold" },
  head: { flexDirection: "row", borderBottomWidth: 1, paddingBottom: 4, fontFamily: "Helvetica-Bold" },
  line: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: "#ccc", paddingVertical: 6 },
  desc: { width: "52%", paddingRight: 8 },
  qty: { width: "10%", textAlign: "right" },
  num: { width: "19%", textAlign: "right" },
  totals: { marginTop: 12, marginLeft: "55%" },
  sum: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
});

type Style = (typeof s)[keyof typeof s];

export function renderInvoicePdf(invoice: InvoiceWithLines): Promise<Buffer> {
  const from = invoice.billFrom as unknown as Party;
  const to = invoice.billTo as unknown as Party;
  const date = (d: Date) => formatInTimeZone(d, from.timezone ?? "Asia/Dhaka", "d MMM yyyy");
  const money = (v: { toFixed(n: number): string }) => v.toFixed(2);
  const text = (value: string, style?: Style) => h(Text, { style }, value);
  const sum = (label: string, value: string, style?: Style) =>
    h(View, { style: s.sum }, text(label, style), text(value, style));
  const optional = [to.company, to.billingAddress, to.email, to.vatNumber && `VAT No: ${to.vatNumber}`].filter(
    Boolean,
  ) as string[];

  const doc = h(
    Document,
    { title: invoice.number },
    h(
      Page,
      { size: "A4", style: s.page },
      h(
        View,
        { style: s.between },
        h(View, null, text("INVOICE", s.title), text(from.name, s.bold)),
        h(
          View,
          null,
          text(invoice.number, s.bold),
          text(`Status: ${invoice.status.replace("_", " ")}`),
          text(`Issued: ${date(invoice.issuedAt)}`),
          text(`Due: ${date(invoice.dueDate)}`),
          text(`Period: ${date(invoice.periodStart)} - ${date(invoice.periodEnd)}`),
        ),
      ),
      h(View, { style: { marginBottom: 20 } }, text("Bill to", s.bold), text(to.name), ...optional.map((v, key) => h(Text, { key }, v))),
      h(
        View,
        { style: s.head },
        text("Description", s.desc),
        text("Qty", s.qty),
        text("Unit price", s.num),
        text(`Amount (${invoice.currency})`, s.num),
      ),
      ...invoice.lineItems.map((l) =>
        h(
          View,
          { key: l.id, style: s.line, wrap: false },
          text(l.description, s.desc),
          text(String(l.quantity), s.qty),
          text(money(l.unitAmount), s.num),
          text(money(l.amount), s.num),
        ),
      ),
      h(
        View,
        { style: s.totals, wrap: false },
        sum("Subtotal", money(invoice.subtotal)),
        sum(`VAT (${money(invoice.vatRate)}%)`, money(invoice.vatAmount)),
        sum(`Total (${invoice.currency})`, money(invoice.total), s.bold),
        sum("Paid", money(invoice.amountPaid)),
        sum("Amount due", invoice.status === "VOID" ? "0.00" : money(invoice.total.sub(invoice.amountPaid)), s.bold),
      ),
    ),
  );
  return renderToBuffer(doc);
}

/* --------------------------------- Storage --------------------------------- */

let client: S3Client | undefined;
const s3 = () =>
  (client ??= new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION ?? "us-east-1",
    forcePathStyle: true, // MinIO
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY ?? "",
      secretAccessKey: process.env.S3_SECRET_KEY ?? "",
    },
  }));

/** Without S3_BUCKET the PDF is just rendered each time. */
export async function getInvoicePdf(invoice: InvoiceWithLines): Promise<Buffer> {
  const Bucket = process.env.S3_BUCKET;
  if (!Bucket) return renderInvoicePdf(invoice);

  // status and paid amount are printed on the PDF, so they are part of the key
  const Key = `invoices/${invoice.merchantId}/${invoice.id}/${invoice.status}-${invoice.amountPaid.toFixed(2)}.pdf`;
  try {
    const hit = await s3().send(new GetObjectCommand({ Bucket, Key }));
    return Buffer.from(await hit.Body!.transformToByteArray());
  } catch (error) {
    if ((error as Error).name !== "NoSuchKey") throw error;
  }
  const pdf = await renderInvoicePdf(invoice);
  await s3().send(new PutObjectCommand({ Bucket, Key, Body: pdf, ContentType: "application/pdf" }));
  return pdf;
}

/* ---------------------------------- Mailer --------------------------------- */

export function createMailer(): Transporter {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST) {
    if (process.env.NODE_ENV === "production") throw new Error("SMTP_HOST is required in production");
    return nodemailer.createTransport({ jsonTransport: true }); // dev: nothing is really sent
  }
  const port = Number(SMTP_PORT ?? 587);
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });
}
