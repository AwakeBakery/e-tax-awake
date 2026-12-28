import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getReadOnlyPool } from "@/lib/db/pool";

const LINE_MAN_COMMISSION_RATE = 0.321;
const DAY_MS = 86_400_000;

interface BranchRow {
  id: string;
  name: string;
}

interface CatalogRow {
  branchId: string;
  catalog: string;
}

interface OrderRow {
  branchId: string;
  channel: string;
  total: string | number;
  shipping: string | number;
  items: string;
}

interface CatalogJson {
  items?: Array<{ id?: string; costBaht?: number | null }>;
}

interface OrderItemJson {
  components?: Array<{ id?: string; quantity?: number }>;
}

function verifyApiKey(req: NextRequest): boolean {
  const expected =
    process.env.DAILY_SALES_API_KEY?.trim() ||
    process.env.ETAX_INGEST_KEY?.trim();
  if (!expected) return false;

  const headerKey =
    req.headers.get("x-api-key")?.trim() ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    "";
  if (!headerKey || headerKey.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(headerKey), Buffer.from(expected));
}

function getYesterdayBangkok(): string {
  const bkkMs = Date.now() + 7 * 60 * 60 * 1000;
  const d = new Date(bkkMs);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function buildCostMap(rawCatalog: string): Map<string, number> {
  const costs = new Map<string, number>();
  try {
    const parsed = JSON.parse(rawCatalog) as CatalogJson;
    for (const item of parsed.items ?? []) {
      if (item.id && item.costBaht !== null && item.costBaht !== undefined) {
        costs.set(item.id, Math.round(Number(item.costBaht) * 100));
      }
    }
  } catch {
    // ignore malformed catalog JSON
  }
  return costs;
}

function computeOrderProfitSatang(
  order: { channel: string; total: number; shipping: number; items: string },
  costs: Map<string, number>
): number | null {
  let parsedItems: OrderItemJson[];
  try {
    parsedItems = JSON.parse(order.items) as OrderItemJson[];
  } catch {
    return null;
  }

  let cost = 0;
  for (const line of parsedItems) {
    for (const part of line.components ?? []) {
      const unitCost = part.id ? costs.get(part.id) : undefined;
      if (unitCost === undefined) {
        return null;
      }
      cost += unitCost * Number(part.quantity ?? 0);
    }
  }

  const commission =
    order.channel === "line-man"
      ? Math.round(order.total * LINE_MAN_COMMISSION_RATE)
      : 0;
  return order.total - order.shipping - commission - cost;
}

/**
 * GET /api/reports/daily-sales?date=YYYY-MM-DD
 *
 * Internal read-only endpoint called by n8n every day at 07:00 Asia/Bangkok.
 * Queries awake-webapp PostgreSQL tables (branches, pos_catalogs, pos_orders)
 * using the exact same revenue, LINE MAN 32.1% commission, shipping, and
 * merchandiseProfit math as awake-bakery.com's admin dashboard.
 *
 * Auth: x-api-key (or Authorization: Bearer) matching ETAX_INGEST_KEY.
 */
export async function GET(req: NextRequest) {
  if (!verifyApiKey(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const rawDate = req.nextUrl.searchParams.get("date")?.trim() || "";
  const reportDate = rawDate || getYesterdayBangkok();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
    return NextResponse.json(
      {
        error: "invalid_date",
        message: "Query parameter 'date' must be in YYYY-MM-DD format.",
      },
      { status: 400 }
    );
  }

  const startMs = Date.parse(`${reportDate}T00:00:00+07:00`);
  if (!Number.isFinite(startMs)) {
    return NextResponse.json({ error: "invalid_date" }, { status: 400 });
  }
  const endMs = startMs + DAY_MS;

  const pool = getReadOnlyPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5000'");

    const [branchesRes, catalogsRes, ordersRes] = await Promise.all([
      client.query<BranchRow>("SELECT id, name FROM branches ORDER BY id ASC"),
      client.query<CatalogRow>('SELECT "branchId", catalog FROM pos_catalogs'),
      client.query<OrderRow>(
        `SELECT "branchId", channel, total, shipping, items
         FROM pos_orders
         WHERE "canceledAt" IS NULL
           AND "createdAt" >= $1
           AND "createdAt" < $2
         ORDER BY sequence ASC`,
        [startMs, endMs]
      ),
    ]);

    await client.query("COMMIT");

    const branchNames = new Map<string, string>();
    for (const b of branchesRes.rows) {
      branchNames.set(b.id, b.name);
    }

    const costByBranch = new Map<string, Map<string, number>>();
    for (const c of catalogsRes.rows) {
      costByBranch.set(c.branchId, buildCostMap(c.catalog));
    }

    const stats = new Map<
      string,
      {
        id: string;
        name: string;
        salesSatang: number;
        commissionSatang: number;
        profitSatang: number;
        missingCostOrders: number;
        shippingSatang: number;
        orders: number;
      }
    >();

    for (const order of ordersRes.rows) {
      const branchId = order.branchId;
      const totalSatang = Number(order.total ?? 0);
      const shippingSatang = Number(order.shipping ?? 0);
      const commissionSatang =
        order.channel === "line-man"
          ? Math.round(totalSatang * LINE_MAN_COMMISSION_RATE)
          : 0;
      const costs = costByBranch.get(branchId) ?? new Map<string, number>();
      const profitSatang = computeOrderProfitSatang(
        {
          channel: order.channel,
          total: totalSatang,
          shipping: shippingSatang,
          items: order.items,
        },
        costs
      );

      const entry = stats.get(branchId) ?? {
        id: branchId,
        name: branchNames.get(branchId) ?? branchId,
        salesSatang: 0,
        commissionSatang: 0,
        profitSatang: 0,
        missingCostOrders: 0,
        shippingSatang: 0,
        orders: 0,
      };

      entry.salesSatang += totalSatang;
      entry.commissionSatang += commissionSatang;
      entry.shippingSatang += shippingSatang;
      entry.orders += 1;
      if (profitSatang === null) {
        entry.missingCostOrders += 1;
      } else {
        entry.profitSatang += profitSatang;
      }
      stats.set(branchId, entry);
    }

    const branches = [...stats.values()]
      .map((b) => ({
        id: b.id,
        name: b.name,
        sales: Number((b.salesSatang / 100).toFixed(2)),
        profit: Number((b.profitSatang / 100).toFixed(2)),
        commission: Number((b.commissionSatang / 100).toFixed(2)),
        shipping: Number((b.shippingSatang / 100).toFixed(2)),
        orders: b.orders,
        missingCostOrders: b.missingCostOrders,
      }))
      .sort((a, b) => b.sales - a.sales);

    const total = branches.reduce(
      (acc, b) => ({
        sales: Number((acc.sales + b.sales).toFixed(2)),
        profit: Number((acc.profit + b.profit).toFixed(2)),
        commission: Number((acc.commission + b.commission).toFixed(2)),
        shipping: Number((acc.shipping + b.shipping).toFixed(2)),
        orders: acc.orders + b.orders,
        missingCostOrders: acc.missingCostOrders + b.missingCostOrders,
      }),
      {
        sales: 0,
        profit: 0,
        commission: 0,
        shipping: 0,
        orders: 0,
        missingCostOrders: 0,
      }
    );

    return NextResponse.json({
      date: reportDate,
      total,
      branches,
    });
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback error
    }
    console.error("Failed to query daily sales report:", err);
    return NextResponse.json(
      {
        error: "query_failed",
        message: "Failed to query daily sales from database.",
      },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
