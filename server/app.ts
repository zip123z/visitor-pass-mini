import { Hono } from "hono";
import type { AppointmentFilterStatus, HealthResponse } from "../shared/types";
import { STATUS_LABELS } from "../shared/types";
import {
  isTerminalStatus,
  isValidIsoDate,
  validateCreateAppointment,
  validateStatusUpdate,
} from "../shared/validation";
import type { AppointmentRepository } from "./repository";

const APP_VERSION = "1.0.0";
const ALLOWED_FILTER_STATUSES = new Set<AppointmentFilterStatus>([
  "pending",
  "booked",
  "checked_in",
  "cancelled",
  "all",
]);

interface AppVariables {
  traceId: string;
}

function logStructuredError(params: {
  traceId: string;
  method: string;
  endpoint: string;
  statusCode: number;
  errorCode: string;
  message: string;
}): void {
  console.error(
    JSON.stringify({
      level: "error",
      timestamp: new Date().toISOString(),
      ...params,
    })
  );
}

export function createApp(getRepo: (c: { env: unknown }) => AppointmentRepository) {
  const app = new Hono<{ Variables: AppVariables }>();

  // Trace ID middleware: reuse incoming X-Trace-Id or generate UUID
  app.use("/api/*", async (c, next) => {
    const incoming = c.req.header("X-Trace-Id")?.trim();
    const traceId = incoming && incoming.length > 0 ? incoming : crypto.randomUUID();
    c.set("traceId", traceId);
    await next();
    c.header("X-Trace-Id", traceId);
  });

  // GET /api/health — 1-minute interval monitoring endpoint for OCB
  app.get("/api/health", async (c) => {
    const traceId = c.get("traceId");
    const repo = getRepo(c);
    try {
      await repo.ping();
      const body: HealthResponse = {
        status: "ok",
        db: "ok",
        version: APP_VERSION,
        checkIntervalSeconds: 60,
        traceId,
        timestamp: new Date().toISOString(),
      };
      return c.json(body, 200);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Database health check failed";
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 503,
        errorCode: "DB_UNAVAILABLE",
        message,
      });
      const body: HealthResponse = {
        status: "degraded",
        db: "error",
        version: APP_VERSION,
        checkIntervalSeconds: 60,
        traceId,
        timestamp: new Date().toISOString(),
      };
      return c.json(body, 503);
    }
  });

  // POST /api/appointments — req-001, req-002
  app.post("/api/appointments", async (c) => {
    const traceId = c.get("traceId");
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 400,
        errorCode: "INVALID_JSON",
        message: "無法解析請求內容，請提供正確的 JSON 格式。",
      });
      return c.json(
        {
          error: {
            code: "INVALID_JSON",
            message: "無法解析請求內容，請提供正確的 JSON 格式。",
            traceId,
          },
        },
        400
      );
    }

    const parsed = validateCreateAppointment(rawBody);
    if (!parsed.ok) {
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 400,
        errorCode: "VALIDATION_ERROR",
        message: parsed.message,
      });
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.message,
            traceId,
          },
        },
        400
      );
    }

    const repo = getRepo(c);
    const appointment = await repo.create(parsed.data);

    return c.json(
      {
        message: `預約建立成功，預約編號：${appointment.id}`,
        appointment,
        traceId,
      },
      201
    );
  });

  // GET /api/appointments — req-003, req-005
  app.get("/api/appointments", async (c) => {
    const traceId = c.get("traceId");
    const dateParam = c.req.query("date")?.trim() || undefined;
    const rawStatus = (c.req.query("status")?.trim() || "pending") as AppointmentFilterStatus;

    if (dateParam && !isValidIsoDate(dateParam)) {
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 400,
        errorCode: "INVALID_DATE",
        message: "date 篩選參數格式須為 YYYY-MM-DD。",
      });
      return c.json(
        {
          error: {
            code: "INVALID_DATE",
            message: "date 篩選參數格式須為 YYYY-MM-DD。",
            traceId,
          },
        },
        400
      );
    }

    if (!ALLOWED_FILTER_STATUSES.has(rawStatus)) {
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 400,
        errorCode: "INVALID_STATUS_FILTER",
        message: "status 篩選參數僅支援 pending、booked、checked_in、cancelled 或 all。",
      });
      return c.json(
        {
          error: {
            code: "INVALID_STATUS_FILTER",
            message: "status 篩選參數僅支援 pending、booked、checked_in、cancelled 或 all。",
            traceId,
          },
        },
        400
      );
    }

    const repo = getRepo(c);
    const items = await repo.list({ date: dateParam, status: rawStatus });

    return c.json(
      {
        items,
        total: items.length,
        filter: { date: dateParam ?? null, status: rawStatus },
        traceId,
      },
      200
    );
  });

  // PATCH /api/appointments/:id/status — req-004, req-005, req-006
  app.patch("/api/appointments/:id/status", async (c) => {
    const traceId = c.get("traceId");
    const id = c.req.param("id");

    // Optional fault injection header for Scenario 3 (OCB incident drill)
    if (c.req.header("X-Simulate-Error") === "500") {
      const message = "模擬報到核銷服務內部錯誤（Scenario 3 演練觸發）。";
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 500,
        errorCode: "SIMULATED_CHECKIN_FAILURE",
        message,
      });
      return c.json(
        {
          error: {
            code: "SIMULATED_CHECKIN_FAILURE",
            message,
            traceId,
          },
        },
        500
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 400,
        errorCode: "INVALID_JSON",
        message: "無法解析請求內容，請提供正確的 JSON 格式。",
      });
      return c.json(
        {
          error: {
            code: "INVALID_JSON",
            message: "無法解析請求內容，請提供正確的 JSON 格式。",
            traceId,
          },
        },
        400
      );
    }

    const parsed = validateStatusUpdate(rawBody);
    if (!parsed.ok) {
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 400,
        errorCode: "VALIDATION_ERROR",
        message: parsed.message,
      });
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.message,
            traceId,
          },
        },
        400
      );
    }

    const repo = getRepo(c);
    const existing = await repo.findById(id);
    if (!existing) {
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 404,
        errorCode: "APPOINTMENT_NOT_FOUND",
        message: `找不到預約編號 ${id}。`,
      });
      return c.json(
        {
          error: {
            code: "APPOINTMENT_NOT_FOUND",
            message: `找不到預約編號 ${id}。`,
            traceId,
          },
        },
        404
      );
    }

    if (isTerminalStatus(existing.status)) {
      const msg = `預約 ${id} 目前狀態為「${STATUS_LABELS[existing.status]}」（終態），不可重複核銷或變更狀態。`;
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 409,
        errorCode: "TERMINAL_STATUS_IMMUTABLE",
        message: msg,
      });
      return c.json(
        {
          error: {
            code: "TERMINAL_STATUS_IMMUTABLE",
            message: msg,
            traceId,
          },
        },
        409
      );
    }

    // Atomic transition protects against concurrent counter check-ins
    const transition = await repo.transitionStatusFromBooked(id, parsed.data.status);
    if (!transition.updated || !transition.record) {
      const msg = `預約 ${id} 已被其他櫃台更新狀態，請重新整理清單後再確認。`;
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 409,
        errorCode: "CONCURRENT_STATUS_CONFLICT",
        message: msg,
      });
      return c.json(
        {
          error: {
            code: "CONCURRENT_STATUS_CONFLICT",
            message: msg,
            traceId,
          },
        },
        409
      );
    }

    return c.json(
      {
        message: `預約 ${id} 狀態已更新為「${STATUS_LABELS[transition.record.status]}」。`,
        appointment: transition.record,
        traceId,
      },
      200
    );
  });

  // PUT / PATCH /api/appointments/:id — req-006 / ac-004: strictly block terminal record modification
  const rejectRecordEdit = async (c: {
    get: (key: "traceId") => string;
    req: { param: (name: string) => string; method: string; path: string };
    env: unknown;
    json: (data: unknown, status: 404 | 405 | 409) => Response;
  }) => {
    const traceId = c.get("traceId");
    const id = c.req.param("id");
    const repo = getRepo(c);
    const existing = await repo.findById(id);

    if (!existing) {
      return c.json(
        {
          error: {
            code: "APPOINTMENT_NOT_FOUND",
            message: `找不到預約編號 ${id}。`,
            traceId,
          },
        },
        404
      );
    }

    if (isTerminalStatus(existing.status)) {
      const message = `預約 ${id} 已為「${STATUS_LABELS[existing.status]}」終態，系統禁止修改終態訪客資料。`;
      logStructuredError({
        traceId,
        method: c.req.method,
        endpoint: c.req.path,
        statusCode: 409,
        errorCode: "TERMINAL_RECORD_READ_ONLY",
        message,
      });
      return c.json(
        {
          error: {
            code: "TERMINAL_RECORD_READ_ONLY",
            message,
            traceId,
          },
        },
        409
      );
    }

    return c.json(
      {
        error: {
          code: "EDIT_NOT_SUPPORTED_IN_V1",
          message: "v1 版本不支援修改預約基本資料，如需異動請取消原預約後重新建立。",
          traceId,
        },
      },
      405
    );
  };

  app.put("/api/appointments/:id", (c) => rejectRecordEdit(c));
  app.patch("/api/appointments/:id", (c) => rejectRecordEdit(c));

  // Global error handler with Trace ID
  app.onError((err, c) => {
    const traceId = c.get("traceId") || crypto.randomUUID();
    logStructuredError({
      traceId,
      method: c.req.method,
      endpoint: c.req.path,
      statusCode: 500,
      errorCode: "INTERNAL_SERVER_ERROR",
      message: err.message || "Unexpected server error",
    });
    c.header("X-Trace-Id", traceId);
    return c.json(
      {
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "系統發生未預期錯誤，請提供 Trace ID 聯繫維運團隊。",
          traceId,
        },
      },
      500
    );
  });

  return app;
}
