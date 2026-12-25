export const prerender = false;

import type { APIRoute } from 'astro';
import { OpsError, errorResponse, intakeTracker, json, requireUser, todayWib } from '../../../lib/ops';

/**
 * GET /api/ops/dashboard — ringkasan operasional untuk semua role kecuali
 * tutor (tutor hanya jadwal/peserta/sertifikat/kehadiran). Angka keuangan
 * disembunyikan dari viewer? Tidak: viewer read-only semua kecuali
 * pembayaran manual/audit/users, jadi ringkasan tetap ditampilkan.
 * Tanggal memakai zona WIB (UTC+7).
 */
export const GET: APIRoute = async ({ locals }) => {
  try {
    const { db, user } = await requireUser(locals);
    if (user.role === 'tutor') {
      throw new OpsError(403, 'Role tutor tidak punya akses dashboard.');
    }
    const today = todayWib();
    const month = today.slice(0, 7);
    const scalar = async (sql: string, binds: unknown[] = []) => {
      const row = await db.prepare(sql).bind(...binds).first<Record<string, number | null>>();
      return row ?? {};
    };
    const num = (v: number | null | undefined) => Number(v ?? 0);

    const [
      followUp,
      leadsTotal,
      leadsByStatus,
      leadsByBrand,
      participants,
      groups,
      manual,
      midtrans,
      invoices,
      tasks,
      classes,
      certificates,
      verifiedMonth,
      followUpList,
      classesList,
      tasksList,
      invoicesList,
    ] = await Promise.all([
      scalar(
        `SELECT
           SUM(CASE WHEN date(follow_up_at) = ? THEN 1 ELSE 0 END) AS due,
           SUM(CASE WHEN date(follow_up_at) < ? THEN 1 ELSE 0 END) AS overdue
         FROM leads
         WHERE follow_up_at IS NOT NULL AND COALESCE(archived, 0) = 0
           AND status NOT IN ('terdaftar', 'converted', 'enrolled', 'closed', 'tutup', 'batal', 'lost')`,
        [today, today],
      ),
      scalar(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status IN ('new', 'baru') THEN 1 ELSE 0 END) AS baru
         FROM leads WHERE COALESCE(archived, 0) = 0`,
      ),
      db.prepare(
        `SELECT status, COUNT(*) AS n FROM leads WHERE COALESCE(archived, 0) = 0 GROUP BY status ORDER BY n DESC`,
      ).all<{ status: string; n: number }>(),
      db.prepare(
        `SELECT COALESCE(brand, 'english_booster') AS brand, COUNT(*) AS n
         FROM leads WHERE COALESCE(archived, 0) = 0 GROUP BY brand ORDER BY n DESC`,
      ).all<{ brand: string; n: number }>(),
      scalar(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status IN ('aktif', 'active') THEN 1 ELSE 0 END) AS aktif
         FROM ops_participants`,
      ),
      scalar(
        `SELECT COUNT(*) AS mendatang FROM ops_groups
         WHERE start_date IS NOT NULL AND date(start_date) >= ?
           AND status NOT IN ('batal', 'cancelled', 'selesai', 'completed')`,
        [today],
      ),
      scalar(`SELECT COUNT(*) AS menunggu FROM ops_manual_payments WHERE status IN ('menunggu', 'pending')`),
      scalar(`SELECT COUNT(*) AS pending FROM payments WHERE status = 'pending'`),
      scalar(
        `SELECT
           SUM(CASE WHEN status = 'jatuh_tempo'
                     OR (status IN ('menunggu', 'sebagian') AND due_date IS NOT NULL AND date(due_date) < ?)
                    THEN 1 ELSE 0 END) AS jatuh_tempo,
           COALESCE(SUM(CASE WHEN status IN ('menunggu', 'sebagian', 'jatuh_tempo') THEN remaining ELSE 0 END), 0) AS piutang,
           SUM(CASE WHEN status IN ('menunggu', 'sebagian', 'jatuh_tempo') AND remaining > 0 THEN 1 ELSE 0 END) AS belum_lunas
         FROM ops_invoices`,
        [today],
      ),
      scalar(
        `SELECT
           SUM(CASE WHEN status IN ('terbuka', 'proses', 'open', 'todo', 'in_progress') THEN 1 ELSE 0 END) AS terbuka,
           SUM(CASE WHEN status IN ('terbuka', 'proses', 'open', 'todo', 'in_progress') AND due_date IS NOT NULL AND date(due_date) < ? THEN 1 ELSE 0 END) AS terlambat
         FROM ops_tasks`,
        [today],
      ),
      scalar(
        `SELECT COUNT(*) AS hari_ini FROM ops_schedule WHERE date(date) = ? AND status NOT IN ('batal', 'cancelled')`,
        [today],
      ),
      scalar(
        `SELECT COUNT(*) AS menunggu FROM ops_certificates WHERE status IN ('menunggu', 'proses', 'pending')`,
      ),
      scalar(
        `SELECT
           (SELECT COUNT(*) FROM ops_manual_payments
             WHERE status = 'verified' AND strftime('%Y-%m', verified_at, '+7 hours') = ?)
           + (SELECT COUNT(*) FROM payments
               WHERE status = 'paid' AND strftime('%Y-%m', paid_at, '+7 hours') = ?) AS jumlah,
           (SELECT COALESCE(SUM(amount), 0) FROM ops_manual_payments
             WHERE status = 'verified' AND strftime('%Y-%m', verified_at, '+7 hours') = ?)
           + (SELECT COALESCE(SUM(gross_amount), 0) FROM payments
               WHERE status = 'paid' AND strftime('%Y-%m', paid_at, '+7 hours') = ?) AS total`,
        [month, month, month, month],
      ),
      db.prepare(
        `SELECT id, name, phone, brand, program, pic, status, follow_up_at
         FROM leads
         WHERE follow_up_at IS NOT NULL AND date(follow_up_at) <= ?
           AND COALESCE(archived, 0) = 0
           AND status NOT IN ('terdaftar', 'converted', 'enrolled', 'closed', 'tutup', 'batal', 'lost')
         ORDER BY follow_up_at ASC LIMIT 10`,
      ).bind(today).all<Record<string, unknown>>(),
      db.prepare(
        `SELECT id, brand, title, program, tutor, room, mode, date, start_time, end_time, status
         FROM ops_schedule WHERE date(date) = ? AND status NOT IN ('batal', 'cancelled')
         ORDER BY start_time ASC LIMIT 20`,
      ).bind(today).all<Record<string, unknown>>(),
      db.prepare(
        `SELECT id, title, pic, assignee, brand, due_date, priority, status
         FROM ops_tasks
         WHERE status IN ('terbuka', 'proses', 'open', 'todo', 'in_progress')
         ORDER BY due_date IS NULL, due_date ASC LIMIT 10`,
      ).all<Record<string, unknown>>(),
      db.prepare(
        `SELECT id, invoice_no, brand, customer_name, total, paid_amount, remaining, due_date, status
         FROM ops_invoices
         WHERE status IN ('menunggu', 'sebagian', 'jatuh_tempo') AND remaining > 0
         ORDER BY due_date IS NULL, due_date ASC LIMIT 10`,
      ).all<Record<string, unknown>>(),
    ]);

    const tracker = await intakeTracker(db).catch((err) => {
      console.error('intake tracker unavailable', err);
      return null;
    });

    const counts = {
      followUpDue: num(followUp.due),
      followUpOverdue: num(followUp.overdue),
      leadsNew: num(leadsTotal.baru),
      leadsTotal: num(leadsTotal.total),
      participantsActive: num(participants.aktif),
      participantsTotal: num(participants.total),
      groupsUpcoming: num(groups.mendatang),
      manualPending: num(manual.menunggu),
      midtransPending: num(midtrans.pending),
      invoicesOverdue: num(invoices.jatuh_tempo),
      invoicesUnpaid: num(invoices.belum_lunas),
      receivables: num(invoices.piutang),
      tasksOpen: num(tasks.terbuka),
      tasksOverdue: num(tasks.terlambat),
      classesToday: num(classes.hari_ini),
      certificatesPending: num(certificates.menunggu),
      paymentsVerifiedThisMonth: num(verifiedMonth.jumlah),
      paymentsVerifiedThisMonthTotal: num(verifiedMonth.total),
    };

    return json({
      ok: true,
      today,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      counts,
      dashboard: {
        leads_total: counts.leadsTotal,
        leads_new: counts.leadsNew,
        follow_up_today: counts.followUpDue,
        followups_overdue: counts.followUpOverdue,
        participants_total: counts.participantsTotal,
        participants_active: counts.participantsActive,
        groups_upcoming: counts.groupsUpcoming,
        manual_pending: counts.manualPending,
        midtrans_pending: counts.midtransPending,
        invoices_unpaid: counts.invoicesUnpaid,
        invoices_overdue: counts.invoicesOverdue,
        unpaid_amount: counts.receivables,
        tasks_open: counts.tasksOpen,
        tasks_overdue: counts.tasksOverdue,
        classes_today: counts.classesToday,
        certificates_pending: counts.certificatesPending,
        revenue_month: counts.paymentsVerifiedThisMonthTotal,
        leads_by_status: leadsByStatus.results ?? [],
        leads_by_brand: leadsByBrand.results ?? [],
        follow_ups: followUpList.results ?? [],
        classes_today_list: classesList.results ?? [],
        tasks_due: tasksList.results ?? [],
        invoices_due: invoicesList.results ?? [],
        intake_tracker: tracker,
      },
      intake_tracker: tracker,
      follow_up_due: counts.followUpDue,
      follow_up_overdue: counts.followUpOverdue,
      leads_new: counts.leadsNew,
      leadsByStatus: leadsByStatus.results ?? [],
      leadsByBrand: leadsByBrand.results ?? [],
      participants_active: counts.participantsActive,
      groups_upcoming: counts.groupsUpcoming,
      manual_pending: counts.manualPending,
      midtrans_pending: counts.midtransPending,
      invoices_overdue: counts.invoicesOverdue,
      receivables: counts.receivables,
      piutang: counts.receivables,
      tasks_open: counts.tasksOpen,
      tasks_overdue: counts.tasksOverdue,
      classes_today: counts.classesToday,
      certificates_pending: counts.certificatesPending,
      payments_verified_this_month: {
        count: counts.paymentsVerifiedThisMonth,
        total: counts.paymentsVerifiedThisMonthTotal,
      },
      followUps: followUpList.results ?? [],
      classesTodayList: classesList.results ?? [],
      tasksDue: tasksList.results ?? [],
      invoicesDue: invoicesList.results ?? [],
    });
  } catch (err) {
    return errorResponse(err);
  }
};
