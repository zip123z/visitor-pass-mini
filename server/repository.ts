import type {
  Appointment,
  AppointmentFilterStatus,
  AppointmentStatus,
  CreateAppointmentInput,
} from "../shared/types";
import { generateAppointmentId } from "../shared/validation";

export interface AppointmentRepository {
  ping(): Promise<void>;
  create(input: CreateAppointmentInput): Promise<Appointment>;
  findById(id: string): Promise<Appointment | null>;
  list(filters: { date?: string; status: AppointmentFilterStatus }): Promise<Appointment[]>;
  transitionStatusFromBooked(
    id: string,
    targetStatus: "checked_in" | "cancelled"
  ): Promise<{ updated: boolean; record: Appointment | null }>;
}

interface AppointmentRow {
  id: string;
  visitor_name: string;
  company_name: string;
  host_name: string;
  visit_date: string;
  status: AppointmentStatus;
  created_at: string;
  updated_at: string;
}

function mapRow(row: AppointmentRow): Appointment {
  return {
    id: row.id,
    visitorName: row.visitor_name,
    companyName: row.company_name,
    hostName: row.host_name,
    visitDate: row.visit_date,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class D1AppointmentRepository implements AppointmentRepository {
  constructor(private readonly db: D1Database) {}

  async ping(): Promise<void> {
    await this.db.prepare("SELECT 1 AS ok").first();
  }

  async create(input: CreateAppointmentInput): Promise<Appointment> {
    const now = new Date().toISOString();
    const id = generateAppointmentId(input.visitDate);

    await this.db
      .prepare(
        `INSERT INTO appointments
          (id, visitor_name, company_name, host_name, visit_date, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'booked', ?, ?)`
      )
      .bind(
        id,
        input.visitorName,
        input.companyName,
        input.hostName,
        input.visitDate,
        now,
        now
      )
      .run();

    return {
      id,
      visitorName: input.visitorName,
      companyName: input.companyName,
      hostName: input.hostName,
      visitDate: input.visitDate,
      status: "booked",
      createdAt: now,
      updatedAt: now,
    };
  }

  async findById(id: string): Promise<Appointment | null> {
    const row = await this.db
      .prepare(
        `SELECT id, visitor_name, company_name, host_name, visit_date, status, created_at, updated_at
         FROM appointments
         WHERE id = ?`
      )
      .bind(id)
      .first<AppointmentRow>();

    return row ? mapRow(row) : null;
  }

  async list(filters: {
    date?: string;
    status: AppointmentFilterStatus;
  }): Promise<Appointment[]> {
    const conditions: string[] = [];
    const params: string[] = [];

    if (filters.date) {
      conditions.push("visit_date = ?");
      params.push(filters.date);
    }

    // Default "pending" view shows only booked visitors (hides cancelled and checked_in)
    if (filters.status === "pending" || filters.status === "booked") {
      conditions.push("status = 'booked'");
    } else if (filters.status === "checked_in" || filters.status === "cancelled") {
      conditions.push("status = ?");
      params.push(filters.status);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `
      SELECT id, visitor_name, company_name, host_name, visit_date, status, created_at, updated_at
      FROM appointments
      ${whereClause}
      ORDER BY visit_date ASC, created_at DESC
    `;

    const result = await this.db
      .prepare(sql)
      .bind(...params)
      .all<AppointmentRow>();

    return (result.results ?? []).map(mapRow);
  }

  async transitionStatusFromBooked(
    id: string,
    targetStatus: "checked_in" | "cancelled"
  ): Promise<{ updated: boolean; record: Appointment | null }> {
    const now = new Date().toISOString();
    const res = await this.db
      .prepare(
        `UPDATE appointments
         SET status = ?, updated_at = ?
         WHERE id = ? AND status = 'booked'`
      )
      .bind(targetStatus, now, id)
      .run();

    const changes = res.meta?.changes ?? 0;
    const record = await this.findById(id);
    return { updated: changes > 0, record };
  }
}

export class InMemoryAppointmentRepository implements AppointmentRepository {
  private readonly store = new Map<string, Appointment>();

  async ping(): Promise<void> {
    return;
  }

  async create(input: CreateAppointmentInput): Promise<Appointment> {
    const now = new Date().toISOString();
    const record: Appointment = {
      id: generateAppointmentId(input.visitDate),
      visitorName: input.visitorName,
      companyName: input.companyName,
      hostName: input.hostName,
      visitDate: input.visitDate,
      status: "booked",
      createdAt: now,
      updatedAt: now,
    };
    this.store.set(record.id, record);
    return { ...record };
  }

  async findById(id: string): Promise<Appointment | null> {
    const found = this.store.get(id);
    return found ? { ...found } : null;
  }

  async list(filters: {
    date?: string;
    status: AppointmentFilterStatus;
  }): Promise<Appointment[]> {
    const items = Array.from(this.store.values()).filter((item) => {
      if (filters.date && item.visitDate !== filters.date) {
        return false;
      }
      if (filters.status === "pending" || filters.status === "booked") {
        return item.status === "booked";
      }
      if (filters.status === "checked_in" || filters.status === "cancelled") {
        return item.status === filters.status;
      }
      return true;
    });

    return items
      .sort((a, b) => {
        if (a.visitDate !== b.visitDate) {
          return a.visitDate.localeCompare(b.visitDate);
        }
        return b.createdAt.localeCompare(a.createdAt);
      })
      .map((item) => ({ ...item }));
  }

  async transitionStatusFromBooked(
    id: string,
    targetStatus: "checked_in" | "cancelled"
  ): Promise<{ updated: boolean; record: Appointment | null }> {
    const existing = this.store.get(id);
    if (!existing) {
      return { updated: false, record: null };
    }
    if (existing.status !== "booked") {
      return { updated: false, record: { ...existing } };
    }
    const updated: Appointment = {
      ...existing,
      status: targetStatus,
      updatedAt: new Date().toISOString(),
    };
    this.store.set(id, updated);
    return { updated: true, record: { ...updated } };
  }
}
