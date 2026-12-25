import { describe, expect, it } from "vitest";
import { toStripeMinorUnits } from "../../src/app/module/gateway/stripe-currency";

describe("Stripe minor units", () => {
  it("converts BDT using two decimals without floating point", () => {
    expect(toStripeMinorUnits("2875.00", "BDT")).toBe(287500);
    expect(toStripeMinorUnits("0.10", "bdt")).toBe(10);
    expect(toStripeMinorUnits("999999.99", "BDT")).toBe(99999999);
  });

  it("supports zero-decimal currencies only with whole units", () => {
    expect(toStripeMinorUnits("500", "JPY")).toBe(500);
    expect(() => toStripeMinorUnits("500.50", "JPY")).toThrow(/too many decimal places/);
  });

  it("supports three-decimal currencies", () => {
    expect(toStripeMinorUnits("1.23", "KWD")).toBe(1230);
  });

  it("fails closed for unsupported currencies", () => {
    expect(() => toStripeMinorUnits("10.00", "XYZ")).toThrow(/not supported/);
    expect(() => toStripeMinorUnits("10.00", "BTC")).toThrow(/not supported/);
  });

  it("rejects zero, negative and over-precise amounts", () => {
    expect(() => toStripeMinorUnits("0", "BDT")).toThrow(/positive/);
    expect(() => toStripeMinorUnits("-1.00", "BDT")).toThrow(/positive/);
    expect(() => toStripeMinorUnits("1.001", "BDT")).toThrow(/decimal places/);
  });
});
