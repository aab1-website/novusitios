import { describe, expect, it } from "vitest";
import { createSimulatedPayments, ExpiredPaymentError, simulatedPaymentsAllowed } from "./pagos-simulado.ts";
import type { Order } from "./pedido.ts";

const order: Order = {
  ref: "ped-000000000000",
  tenantId: "demo-a",
  status: "pending_payment",
  createdAt: new Date(0).toISOString(),
  lines: [],
  totalCents: 10000,
  customer: { name: "Persona Ficticia", email: "persona@demo.example", phone: "70000000" },
  accessTokenHash: "0".repeat(64),
  payment: { transactionId: "sim-0", amountCents: 10000, expiresAt: new Date(1000).toISOString(), paidAt: null, simulated: true },
};

describe("pago simulado", () => {
  it("el candado solo admite local y staging", () => {
    for (const env of [undefined, "", "production", "PRODUCTION", "prod", " staging", "staging "]) expect(simulatedPaymentsAllowed(env), String(env)).toBe(false);
    for (const env of ["local", "staging"]) expect(simulatedPaymentsAllowed(env), env).toBe(true);
  });

  it("la fábrica lanza en producción y con APP_ENV ausente", () => {
    for (const env of ["production", undefined, "PRODUCTION"]) expect(() => createSimulatedPayments({ env })).toThrow("El pago simulado no se usa en producción");
  });

  it("emite una transacción con su vencimiento y rechaza montos que no son enteros positivos", () => {
    const payments = createSimulatedPayments({ env: "staging", clock: () => 0 });
    const qr = payments.createQr({ orderRef: order.ref, amountCents: 100, expiresInMinutes: 15 });
    expect(qr.transactionId).toMatch(/^sim-[0-9a-f]{16}$/);
    expect(qr.expiresAt).toBe(new Date(900_000).toISOString());
    for (const amountCents of [0, -1, 1.5]) expect(() => payments.createQr({ orderRef: order.ref, amountCents, expiresInMinutes: 15 })).toThrow();
  });

  it("confirmar un pago vencido lanza", () => {
    const payments = createSimulatedPayments({ env: "staging" });
    expect(() => payments.confirmSimulated(order, 1001)).toThrow(ExpiredPaymentError);
    expect(() => payments.confirmSimulated({ ...order, status: "expired" }, 0)).toThrow(ExpiredPaymentError);
  });

  it("confirmar dos veces es idempotente", () => {
    const payments = createSimulatedPayments({ env: "local" });
    const paid = payments.confirmSimulated(order, 500);
    expect(paid).toMatchObject({ status: "paid", payment: { paidAt: new Date(500).toISOString() } });
    expect(payments.confirmSimulated(paid, 5000)).toBe(paid);
  });

  it("no confirma si el monto del pago difiere del total", () => {
    const payments = createSimulatedPayments({ env: "staging" });
    expect(() => payments.confirmSimulated({ ...order, totalCents: 1 }, 0)).toThrow("no coincide");
  });
});
