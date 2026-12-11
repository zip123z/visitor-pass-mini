export type AppointmentStatus = "booked" | "checked_in" | "cancelled";

export type AppointmentFilterStatus = "pending" | "booked" | "checked_in" | "cancelled" | "all";

export interface Appointment {
  id: string;
  visitorName: string;
  companyName: string;
  hostName: string;
  visitDate: string; // YYYY-MM-DD
  status: AppointmentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAppointmentInput {
  visitorName: string;
  companyName: string;
  hostName: string;
  visitDate: string;
}

export interface UpdateStatusInput {
  status: "checked_in" | "cancelled";
}

export interface ListAppointmentsQuery {
  date?: string;
  status?: AppointmentFilterStatus;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    traceId: string;
  };
}

export interface HealthResponse {
  status: "ok" | "degraded";
  db: "ok" | "error";
  version: string;
  checkIntervalSeconds: number;
  traceId: string;
  timestamp: string;
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  booked: "已預約",
  checked_in: "已報到",
  cancelled: "已取消",
};

export const TERMINAL_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  "checked_in",
  "cancelled",
]);
