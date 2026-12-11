import type { AppointmentStatus, CreateAppointmentInput, UpdateStatusInput } from "./types";
import { TERMINAL_STATUSES } from "./types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function validateCreateAppointment(
  payload: unknown
): { ok: true; data: CreateAppointmentInput } | { ok: false; message: string } {
  if (!payload || typeof payload !== "object") {
    return { ok: false, message: "請提供有效的 JSON 預約資料。" };
  }

  const raw = payload as Record<string, unknown>;
  const visitorName = typeof raw.visitorName === "string" ? raw.visitorName.trim() : "";
  const companyName = typeof raw.companyName === "string" ? raw.companyName.trim() : "";
  const hostName = typeof raw.hostName === "string" ? raw.hostName.trim() : "";
  const visitDate = typeof raw.visitDate === "string" ? raw.visitDate.trim() : "";

  if (!visitorName) {
    return { ok: false, message: "訪客姓名為必填欄位。" };
  }
  if (!companyName) {
    return { ok: false, message: "公司名稱為必填欄位。" };
  }
  if (!hostName) {
    return { ok: false, message: "拜訪對象為必填欄位。" };
  }
  if (!visitDate || !isValidIsoDate(visitDate)) {
    return { ok: false, message: "預約日期為必填欄位，且格式須為 YYYY-MM-DD。" };
  }

  return {
    ok: true,
    data: {
      visitorName,
      companyName,
      hostName,
      visitDate,
    },
  };
}

export function validateStatusUpdate(
  payload: unknown
): { ok: true; data: UpdateStatusInput } | { ok: false; message: string } {
  if (!payload || typeof payload !== "object") {
    return { ok: false, message: "請提供有效的狀態更新資料。" };
  }

  const raw = payload as Record<string, unknown>;
  if (raw.status !== "checked_in" && raw.status !== "cancelled") {
    return {
      ok: false,
      message: "目標狀態僅支援 checked_in（已報到）或 cancelled（已取消）。",
    };
  }

  return {
    ok: true,
    data: { status: raw.status },
  };
}

export function isTerminalStatus(status: AppointmentStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function generateAppointmentId(visitDate: string): string {
  const compactDate = visitDate.replaceAll("-", "");
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase();
  return `VP-${compactDate}-${suffix}`;
}
