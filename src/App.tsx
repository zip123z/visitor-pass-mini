import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Lock,
  RefreshCw,
  UserPlus,
  XCircle,
} from "lucide-react";
import type {
  Appointment,
  AppointmentFilterStatus,
  AppointmentStatus,
  HealthResponse,
} from "../shared/types";
import { STATUS_LABELS } from "../shared/types";

type ActiveTab = "book" | "desk";

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function statusBadgeClass(status: AppointmentStatus): string {
  switch (status) {
    case "booked":
      return "bg-sky-100 text-sky-800 border-sky-200";
    case "checked_in":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "cancelled":
      return "bg-slate-200 text-slate-600 border-slate-300";
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("book");
  const [lastTraceId, setLastTraceId] = useState<string>("");
  const [health, setHealth] = useState<HealthResponse | null>(null);

  // Booking form state (v1 strictly 4 required fields)
  const [visitorName, setVisitorName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [hostName, setHostName] = useState("");
  const [visitDate, setVisitDate] = useState(getTodayIso());
  const [submitting, setSubmitting] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [createdRecord, setCreatedRecord] = useState<Appointment | null>(null);

  // Reception desk list state
  const [filterDate, setFilterDate] = useState(getTodayIso());
  const [filterStatus, setFilterStatus] = useState<AppointmentFilterStatus>("pending");
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [deskNotice, setDeskNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const fetchHealth = useCallback(async () => {
    try {
      const res = await fetch("/api/health");
      const trace = res.headers.get("X-Trace-Id");
      if (trace) setLastTraceId(trace);
      const data = (await res.json()) as HealthResponse;
      setHealth(data);
    } catch {
      setHealth(null);
    }
  }, []);

  const fetchAppointments = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (filterDate) params.set("date", filterDate);
      params.set("status", filterStatus);

      const res = await fetch(`/api/appointments?${params.toString()}`);
      const trace = res.headers.get("X-Trace-Id");
      if (trace) setLastTraceId(trace);

      const data = (await res.json()) as {
        items?: Appointment[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setDeskNotice({
          type: "error",
          text: data?.error?.message ?? "無法取得訪客預約清單。",
        });
        return;
      }
      setAppointments(data.items ?? []);
    } catch {
      setDeskNotice({ type: "error", text: "連線異常，無法讀取訪客清單。" });
    } finally {
      setLoadingList(false);
    }
  }, [filterDate, filterStatus]);

  useEffect(() => {
    void fetchHealth();
  }, [fetchHealth]);

  useEffect(() => {
    if (activeTab === "desk") {
      void fetchAppointments();
    }
  }, [activeTab, fetchAppointments]);

  async function handleCreateAppointment(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setBookError(null);
    setCreatedRecord(null);

    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorName,
          companyName,
          hostName,
          visitDate,
        }),
      });
      const trace = res.headers.get("X-Trace-Id");
      if (trace) setLastTraceId(trace);

      const data = (await res.json()) as {
        appointment?: Appointment;
        error?: { message?: string };
      };
      if (!res.ok) {
        setBookError(data?.error?.message ?? "建立預約失敗，請檢查輸入資料。");
        return;
      }

      setCreatedRecord(data.appointment ?? null);
      setVisitorName("");
      setCompanyName("");
      setHostName("");
    } catch {
      setBookError("網路異常，無法送出預約表單。");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusUpdate(id: string, targetStatus: "checked_in" | "cancelled") {
    setBusyId(id);
    setDeskNotice(null);

    try {
      const res = await fetch(`/api/appointments/${encodeURIComponent(id)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: targetStatus }),
      });
      const trace = res.headers.get("X-Trace-Id");
      if (trace) setLastTraceId(trace);

      const data = (await res.json()) as {
        message?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setDeskNotice({
          type: "error",
          text: data?.error?.message ?? "狀態更新失敗。",
        });
      } else {
        setDeskNotice({
          type: "ok",
          text: data.message ?? "狀態更新成功。",
        });
      }
      await fetchAppointments();
    } catch {
      setDeskNotice({ type: "error", text: "網路異常，無法更新訪客狀態。" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-sky-600 flex items-center justify-center">
              <Building2 className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Visitor Pass Mini</h1>
              <p className="text-xs text-slate-400">企業訪客預約與櫃台報到系統 v1.0</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                health?.status === "ok"
                  ? "bg-emerald-950/60 text-emerald-300 border-emerald-700"
                  : "bg-amber-950/60 text-amber-300 border-amber-700"
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              {health?.status === "ok" ? "系統正常（D1 已連線）" : "健康檢查中"}
            </span>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex gap-2 pt-3">
          <button
            type="button"
            onClick={() => setActiveTab("book")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
              activeTab === "book"
                ? "border-sky-600 text-sky-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <UserPlus className="w-4 h-4" />
            員工訪客預約登記
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("desk")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
              activeTab === "desk"
                ? "border-sky-600 text-sky-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            櫃台報到清單管理
          </button>
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {activeTab === "book" ? (
          <section className="max-w-xl mx-auto">
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8">
              <h2 className="text-xl font-bold text-slate-900">新增訪客預約</h2>
              <p className="text-sm text-slate-500 mt-1">
                請填寫以下 4 項訪客必填資訊。送出後系統將自動核發唯一預約編號，初始狀態為「已預約」。
              </p>

              <form onSubmit={handleCreateAppointment} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="visitorName"
                    className="block text-sm font-medium text-slate-700 mb-1"
                  >
                    訪客姓名 <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="visitorName"
                    type="text"
                    required
                    value={visitorName}
                    onChange={(e) => setVisitorName(e.target.value)}
                    placeholder="例如：王小明"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="companyName"
                    className="block text-sm font-medium text-slate-700 mb-1"
                  >
                    公司名稱 <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="companyName"
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="例如：星海科技股份有限公司"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="hostName"
                    className="block text-sm font-medium text-slate-700 mb-1"
                  >
                    拜訪對象 <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="hostName"
                    type="text"
                    required
                    value={hostName}
                    onChange={(e) => setHostName(e.target.value)}
                    placeholder="例如：陳經理（產品部）"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="visitDate"
                    className="block text-sm font-medium text-slate-700 mb-1"
                  >
                    預約日期 <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="visitDate"
                    type="date"
                    required
                    value={visitDate}
                    onChange={(e) => setVisitDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                  />
                </div>

                {bookError && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                    {bookError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-sky-600 hover:bg-sky-700 disabled:bg-slate-400 text-white font-semibold py-2.5 px-4 text-sm transition-colors cursor-pointer"
                >
                  {submitting ? "送出預約中..." : "送出預約登記"}
                </button>
              </form>

              {createdRecord && (
                <div className="mt-6 rounded-xl bg-emerald-50 border border-emerald-200 p-4">
                  <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                    <CheckCircle2 className="w-4 h-4" />
                    預約建立成功
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-y-2 text-sm">
                    <dt className="text-slate-500">預約編號</dt>
                    <dd className="font-mono font-semibold text-slate-900">{createdRecord.id}</dd>
                    <dt className="text-slate-500">訪客姓名</dt>
                    <dd className="text-slate-900">{createdRecord.visitorName}</dd>
                    <dt className="text-slate-500">預約日期</dt>
                    <dd className="text-slate-900">{createdRecord.visitDate}</dd>
                    <dt className="text-slate-500">目前狀態</dt>
                    <dd className="font-semibold text-sky-700">
                      {STATUS_LABELS[createdRecord.status]}
                    </dd>
                  </dl>
                </div>
              )}
            </div>
          </section>
        ) : (
          <section className="space-y-5">
            {/* Filter Controls */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label
                    htmlFor="filterDate"
                    className="block text-xs font-semibold text-slate-600 mb-1"
                  >
                    預約日期
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="filterDate"
                      type="date"
                      value={filterDate}
                      onChange={(e) => setFilterDate(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => setFilterDate("")}
                      className="text-xs text-slate-500 hover:text-slate-800 underline cursor-pointer"
                    >
                      顯示全部日期
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="filterStatus"
                    className="block text-xs font-semibold text-slate-600 mb-1"
                  >
                    狀態篩選
                  </label>
                  <select
                    id="filterStatus"
                    value={filterStatus}
                    onChange={(e) =>
                      setFilterStatus(e.target.value as AppointmentFilterStatus)
                    }
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="pending">待報到清單（預設，隱藏已取消）</option>
                    <option value="checked_in">已報到</option>
                    <option value="cancelled">已取消</option>
                    <option value="all">全部紀錄（含已取消）</option>
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void fetchAppointments()}
                disabled={loadingList}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loadingList ? "animate-spin" : ""}`} />
                重新整理
              </button>
            </div>

            {deskNotice && (
              <div
                className={`rounded-lg px-4 py-3 text-sm border ${
                  deskNotice.type === "ok"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-rose-50 border-rose-200 text-rose-700"
                }`}
              >
                {deskNotice.text}
              </div>
            )}

            {/* Appointments Table */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <Calendar className="w-4 h-4 text-sky-600" />
                  訪客清單（共 {appointments.length} 筆）
                </div>
                <span className="text-xs text-slate-500">
                  「已報到」與「已取消」為不可變更終態
                </span>
              </div>

              {appointments.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  目前篩選條件下尚無訪客預約紀錄。
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <th className="py-3 px-4 font-semibold">預約編號</th>
                        <th className="py-3 px-4 font-semibold">訪客姓名</th>
                        <th className="py-3 px-4 font-semibold">公司名稱</th>
                        <th className="py-3 px-4 font-semibold">拜訪對象</th>
                        <th className="py-3 px-4 font-semibold">預約日期</th>
                        <th className="py-3 px-4 font-semibold">狀態</th>
                        <th className="py-3 px-4 font-semibold text-right">櫃台操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {appointments.map((item) => {
                        const isBooked = item.status === "booked";
                        return (
                          <tr key={item.id} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-800">
                              {item.id}
                            </td>
                            <td className="py-3.5 px-4 font-medium text-slate-900">
                              {item.visitorName}
                            </td>
                            <td className="py-3.5 px-4 text-slate-600">{item.companyName}</td>
                            <td className="py-3.5 px-4 text-slate-600">{item.hostName}</td>
                            <td className="py-3.5 px-4 font-mono text-xs text-slate-600">
                              {item.visitDate}
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadgeClass(
                                  item.status
                                )}`}
                              >
                                {STATUS_LABELS[item.status]}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {isBooked ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={busyId === item.id}
                                    onClick={() =>
                                      void handleStatusUpdate(item.id, "checked_in")
                                    }
                                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    報到核銷
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === item.id}
                                    onClick={() =>
                                      void handleStatusUpdate(item.id, "cancelled")
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-50 text-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    取消預約
                                  </button>
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                                  <Lock className="w-3.5 h-3.5" />
                                  終態鎖定（唯讀）
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Footer with Trace ID */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>Visitor Pass Mini v1.0 · Software Factory Reference App</span>
          <span className="font-mono">
            Last X-Trace-Id: {lastTraceId || "—"}
          </span>
        </div>
      </footer>
    </div>
  );
}
