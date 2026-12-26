import { describe, expect, it } from "vitest";
import {
  type CafeSettingsInput,
  normaliseAbn,
  parseCafeSettings,
  parseSuburbList,
} from "./cafe-settings";

const valid: CafeSettingsInput = {
  name: "Mad Shak's",
  email: "hello@example.com",
  phone: "03 9000 0000",
  addressLine1: "56 Letcon Drive",
  suburb: "Bangholme",
  state: "VIC",
  postcode: "3175",
  abn: "51824753556",
  timezone: "Australia/Melbourne",
  deliveryEnabled: true,
  deliveryFee: "15",
  deliveryFreeOver: "$200.00",
  deliverySuburbs: "Bangholme\nKeysborough",
  quoteValidDays: "14",
  orderPrefix: "ms",
  invoicePaymentDetails: " BSB 000-000 ",
};

function errorFor(changes: Partial<CafeSettingsInput>): string | null {
  const result = parseCafeSettings({ ...valid, ...changes });
  return result.ok ? null : result.error;
}

describe("parseCafeSettings", () => {
  it("turns dollars into cents and tidies the rest", () => {
    const result = parseCafeSettings(valid);
    expect(result).toEqual({
      ok: true,
      settings: {
        name: "Mad Shak's",
        email: "hello@example.com",
        phone: "03 9000 0000",
        addressLine1: "56 Letcon Drive",
        suburb: "Bangholme",
        state: "VIC",
        postcode: "3175",
        abn: "51 824 753 556",
        timezone: "Australia/Melbourne",
        deliveryEnabled: true,
        deliveryFeeCents: 1500,
        deliveryFreeOverCents: 20000,
        deliverySuburbs: ["Bangholme", "Keysborough"],
        quoteValidDays: 14,
        orderPrefix: "MS",
        invoicePaymentDetails: "BSB 000-000",
      },
    });
  });

  it("stores blank optional details as nothing rather than empty text", () => {
    const result = parseCafeSettings({
      ...valid,
      email: " ",
      phone: "",
      abn: "",
      postcode: "",
      state: "",
    });
    expect(result.ok && result.settings).toMatchObject({
      email: null,
      phone: null,
      abn: null,
      postcode: null,
      state: null,
    });
  });

  it("refuses a negative delivery fee", () => {
    expect(errorFor({ deliveryFee: "-5" })).toBe("The delivery fee can't be negative.");
  });

  it("refuses a fee that is not an amount", () => {
    expect(errorFor({ deliveryFee: "fifteen" })).toMatch(/amount like 15.00/);
    expect(errorFor({ deliveryFee: "" })).toMatch(/amount like 15.00/);
    expect(errorFor({ deliveryFreeOver: "1.234" })).toMatch(/free-delivery amount/);
  });

  it("allows free delivery for everyone with a zero fee", () => {
    const result = parseCafeSettings({ ...valid, deliveryFee: "0" });
    expect(result.ok && result.settings.deliveryFeeCents).toBe(0);
  });

  it("refuses an empty suburb list while delivery is on", () => {
    expect(errorFor({ deliverySuburbs: " \n \n" })).toBe(
      "Add at least one suburb you deliver to, or turn delivery off.",
    );
  });

  it("allows an empty suburb list once delivery is off", () => {
    const result = parseCafeSettings({ ...valid, deliveryEnabled: false, deliverySuburbs: "" });
    expect(result.ok && result.settings.deliverySuburbs).toEqual([]);
  });

  it("needs a name", () => {
    expect(errorFor({ name: "  " })).toBe("Give the cafe a name.");
  });

  it("checks email, phone, postcode, state and timezone", () => {
    expect(errorFor({ email: "not-an-email" })).toMatch(/email/);
    expect(errorFor({ phone: "call me" })).toMatch(/phone/);
    expect(errorFor({ postcode: "317" })).toMatch(/four digits/);
    expect(errorFor({ state: "Victoria" })).toMatch(/state/);
    expect(errorFor({ timezone: "Mars/Olympus" })).toMatch(/timezone/);
  });

  it("refuses an ABN that fails its checksum", () => {
    expect(errorFor({ abn: "51824753557" })).toMatch(/ABN/);
  });

  it("keeps quote validity to whole days between 1 and 90", () => {
    expect(errorFor({ quoteValidDays: "0" })).toMatch(/1 to 90/);
    expect(errorFor({ quoteValidDays: "7.5" })).toMatch(/1 to 90/);
    expect(errorFor({ quoteValidDays: "" })).toMatch(/1 to 90/);
    expect(errorFor({ quoteValidDays: "90" })).toBeNull();
  });
});

describe("order number prefix", () => {
  it("may be left blank to use the default", () => {
    const result = parseCafeSettings({ ...valid, orderPrefix: " " });
    expect(result.ok && result.settings.orderPrefix).toBeNull();
  });

  it("refuses anything but up to six letters or digits", () => {
    expect(errorFor({ orderPrefix: "MS-" })).toMatch(/prefix/);
    expect(errorFor({ orderPrefix: "TOOLONG" })).toMatch(/prefix/);
  });
});

describe("parseSuburbList", () => {
  it("drops blanks, tidies spacing and keeps each suburb once", () => {
    expect(
      parseSuburbList("Bangholme\n\n  Dandenong   South \nbangholme, Keysborough,\n"),
    ).toEqual(["Bangholme", "Dandenong South", "Keysborough"]);
  });
});

describe("normaliseAbn", () => {
  it("spaces a valid ABN the way the register shows it", () => {
    expect(normaliseAbn("51 824 753 556")).toBe("51 824 753 556");
    expect(normaliseAbn("51824753556")).toBe("51 824 753 556");
  });

  it("refuses the wrong length or a bad checksum", () => {
    expect(normaliseAbn("5182475355")).toBeNull();
    expect(normaliseAbn("12345678901")).toBeNull();
  });
});
