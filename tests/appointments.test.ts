import { describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { InMemoryAppointmentRepository } from "../server/repository";
import type { ApiErrorBody, Appointment, HealthResponse } from "../shared/types";

interface AppointmentResponse {
  message: string;
  appointment: Appointment;
  traceId: string;
}

interface ListResponse {
  items: Appointment[];
  total: number;
  traceId: string;
}

function createTestServer() {
  const repo = new InMemoryAppointmentRepository();
  const app = createApp(() => repo);
  return { app, repo };
}

describe("Visitor Pass Mini API (AC-001 to AC-004 & Observability)", () => {
  it("GET /api/health returns ok status, 60s check interval, and X-Trace-Id header", async () => {
    const { app } = createTestServer();
    const res = await app.request("/api/health", {
      headers: { "X-Trace-Id": "trace-health-001" },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Trace-Id")).toBe("trace-health-001");
    const body = (await res.json()) as HealthResponse;
    expect(body.status).toBe("ok");
    expect(body.db).toBe("ok");
    expect(body.checkIntervalSeconds).toBe(60);
    expect(body.traceId).toBe("trace-health-001");
  });

  it("AC-001 (req-001, req-002): creates an appointment with unique ID and initial status booked", async () => {
    const { app } = createTestServer();
    const res = await app.request("/api/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitorName: "王小明",
        companyName: "星海科技",
        hostName: "陳經理",
        visitDate: "2026-12-11",
      }),
    });

    expect(res.status).toBe(201);
    expect(res.headers.get("X-Trace-Id")).toBeTruthy();

    const body = (await res.json()) as AppointmentResponse;
    expect(body.appointment.id).toMatch(/^VP-20261211-[A-F0-9]{6}$/);
    expect(body.appointment.status).toBe("booked");
    expect(body.message).toContain(body.appointment.id);
  });

  it("rejects creation when any of the 4 required fields is missing", async () => {
    const { app } = createTestServer();
    const res = await app.request("/api/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitorName: "王小明",
        companyName: "",
        hostName: "陳經理",
        visitDate: "2026-12-11",
      }),
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiErrorBody;
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.traceId).toBeTruthy();
  });

  it("AC-002 (req-003, req-004): checks in a booked visitor and blocks duplicate check-in with 409", async () => {
    const { app } = createTestServer();
    const createdRes = await app.request("/api/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitorName: "林美玲",
        companyName: "雲端創新",
        hostName: "李副總",
        visitDate: "2026-12-11",
      }),
    });
    const { appointment } = (await createdRes.json()) as AppointmentResponse;

    // First check-in succeeds
    const checkInRes = await app.request(`/api/appointments/${appointment.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "checked_in" }),
    });
    expect(checkInRes.status).toBe(200);
    const checkInBody = (await checkInRes.json()) as AppointmentResponse;
    expect(checkInBody.appointment.status).toBe("checked_in");

    // Disappears from default pending list
    const pendingRes = await app.request("/api/appointments?date=2026-12-11");
    const pendingBody = (await pendingRes.json()) as ListResponse;
    expect(pendingBody.items).toHaveLength(0);

    // Duplicate check-in is blocked with 409 Conflict
    const dupRes = await app.request(`/api/appointments/${appointment.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "checked_in" }),
    });
    expect(dupRes.status).toBe(409);
    const dupBody = (await dupRes.json()) as ApiErrorBody;
    expect(dupBody.error.code).toBe("TERMINAL_STATUS_IMMUTABLE");
  });

  it("AC-003 (req-003, req-005): hides cancelled visitors from default pending list, shows them in all, and blocks check-in", async () => {
    const { app } = createTestServer();
    const createdRes = await app.request("/api/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitorName: "張大華",
        companyName: "宏遠製造",
        hostName: "吳協理",
        visitDate: "2026-12-11",
      }),
    });
    const { appointment } = (await createdRes.json()) as AppointmentResponse;

    // Cancel appointment
    const cancelRes = await app.request(`/api/appointments/${appointment.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "cancelled" }),
    });
    expect(cancelRes.status).toBe(200);

    // Hidden in default pending list
    const pendingRes = await app.request("/api/appointments?date=2026-12-11&status=pending");
    const pendingBody = (await pendingRes.json()) as ListResponse;
    expect(pendingBody.items).toHaveLength(0);

    // Visible in "all" list for auditing
    const allRes = await app.request("/api/appointments?date=2026-12-11&status=all");
    const allBody = (await allRes.json()) as ListResponse;
    expect(allBody.items).toHaveLength(1);
    expect(allBody.items[0].status).toBe("cancelled");

    // Attempting check-in on cancelled record is rejected
    const retryRes = await app.request(`/api/appointments/${appointment.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "checked_in" }),
    });
    expect(retryRes.status).toBe(409);
  });

  it("AC-004 (req-006): strictly forbids editing visitor data in terminal states", async () => {
    const { app } = createTestServer();
    const createdRes = await app.request("/api/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitorName: "趙子龍",
        companyName: "晨曦顧問",
        hostName: "周總監",
        visitDate: "2026-12-11",
      }),
    });
    const { appointment } = (await createdRes.json()) as AppointmentResponse;

    await app.request(`/api/appointments/${appointment.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "checked_in" }),
    });

    const editRes = await app.request(`/api/appointments/${appointment.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitorName: "竄改姓名" }),
    });

    expect(editRes.status).toBe(409);
    const editBody = (await editRes.json()) as ApiErrorBody;
    expect(editBody.error.code).toBe("TERMINAL_RECORD_READ_ONLY");
  });

  it("Scenario 3 drill: supports X-Simulate-Error: 500 with structured Trace ID response", async () => {
    const { app } = createTestServer();
    const res = await app.request("/api/appointments/VP-20261211-TEST01/status", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "X-Trace-Id": "otel-drill-500",
        "X-Simulate-Error": "500",
      },
      body: JSON.stringify({ status: "checked_in" }),
    });

    expect(res.status).toBe(500);
    expect(res.headers.get("X-Trace-Id")).toBe("otel-drill-500");
    const body = (await res.json()) as ApiErrorBody;
    expect(body.error.code).toBe("SIMULATED_CHECKIN_FAILURE");
    expect(body.error.traceId).toBe("otel-drill-500");
  });
});
