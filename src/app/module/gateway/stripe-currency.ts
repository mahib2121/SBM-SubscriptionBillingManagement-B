import { Prisma } from "../../../generated/prisma/client";
import { AppError } from "../../errors/AppError";

/**
 * Stripe-supported presentment currencies whose minor-unit exponent is explicit here.
 * Keeping this list closed prevents an unsupported invoice currency from being charged
 * with the wrong multiplier. Three-decimal currencies produce multiples of ten in
 * Stripe's smallest unit when the source amount has at most two decimals.
 */
const MINOR_UNITS: Readonly<Record<string, number>> = Object.freeze({
  // Zero-decimal currencies
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, JPY: 0, KMF: 0, KRW: 0, MGA: 0, PYG: 0,
  RWF: 0, UGX: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  // Two-decimal currencies
  AED: 2, AUD: 2, BDT: 2, BGN: 2, BRL: 2, CAD: 2, CHF: 2, CZK: 2, DKK: 2,
  EGP: 2, EUR: 2, GBP: 2, GHS: 2, HKD: 2, HUF: 2, IDR: 2, ILS: 2, INR: 2,
  KES: 2, LKR: 2, MXN: 2, MYR: 2, NGN: 2, NOK: 2, NPR: 2, NZD: 2, PHP: 2,
  PKR: 2, PLN: 2, QAR: 2, RON: 2, SAR: 2, SEK: 2, SGD: 2, THB: 2, TRY: 2,
  ZAR: 2,
  // Three-decimal currencies supported by Stripe
  BHD: 3, JOD: 3, KWD: 3, OMR: 3, TND: 3,
});

export const normalizeCurrency = (currency: string): string => currency.trim().toUpperCase();

export const getCurrencyMinorUnits = (currency: string): number => {
  const code = normalizeCurrency(currency);
  const exponent = MINOR_UNITS[code];
  if (exponent === undefined) {
    throw new AppError(422, `Currency ${code || "(empty)"} is not supported for Stripe payments`, "UNSUPPORTED_CURRENCY");
  }
  return exponent;
};

/**
 * Converts a database Decimal/string amount to Stripe's integer minor units.
 * No floating-point multiplication or rounding is performed.
 */
export const toStripeMinorUnits = (amount: Prisma.Decimal | string, currency: string): number => {
  const code = normalizeCurrency(currency);
  const exponent = getCurrencyMinorUnits(code);
  const value = new Prisma.Decimal(amount);

  if (!value.isFinite() || value.lte(0)) {
    throw new AppError(422, "Payment amount must be positive", "INVALID_AMOUNT");
  }
  if (value.decimalPlaces() > exponent) {
    throw new AppError(422, `Amount has too many decimal places for ${code}`, "INVALID_AMOUNT");
  }

  const minor = value.mul(new Prisma.Decimal(10).pow(exponent));
  if (!minor.isInteger()) {
    throw new AppError(422, "Amount cannot be represented in the currency's minor unit", "INVALID_AMOUNT");
  }

  const result = minor.toNumber();
  if (!Number.isSafeInteger(result)) {
    throw new AppError(422, "Payment amount is too large", "INVALID_AMOUNT");
  }
  return result;
};

export const stripeCurrencyCodes = (): readonly string[] => Object.keys(MINOR_UNITS);
