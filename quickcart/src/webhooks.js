import express, { Router } from "express";
import { validSignature } from "./gateway.js";
import { HttpError } from "./http.js";

function parseEvent(req) {
  if (!Buffer.isBuffer(req.body) || !validSignature(req.body, req.get("x-razorpay-signature"))) {
    throw new HttpError(401, "Bad signature");
  }
  try {
    return JSON.parse(req.body.toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}

export function webhookRoutes(db) {
  const router = Router();
  router.use(express.raw({ type: "application/json" }));

  router.post("/payment", async (req, res) => {
    const event = parseEvent(req);
    const payment = event?.payload?.payment?.entity;
    if (event?.event !== "payment.captured" || !payment) return res.json({ ignored: true });

    const result = await db.transaction(async (tx) => {
      // The payment ID is part of the signed body, so a replay cannot pretend to be a new event.
      const seen = await tx.query(
        "INSERT INTO processed_events VALUES ($1) ON CONFLICT DO NOTHING RETURNING event_id",
        [`payment.captured:${payment.id}`],
      );
      if (!seen.rows.length) return { ok: true, duplicate: true };

      const { rows } = await tx.query(
        `UPDATE orders SET status = 'paid', payment_id = $1
         WHERE gateway_order_id = $2 AND total_paise = $3 AND $4 = 'INR' AND status = 'pending' RETURNING id`,
        [payment.id, payment.order_id, payment.amount, payment.currency],
      );
      if (!rows.length) throw new HttpError(422, "Payment does not match a pending order");
      await tx.query("INSERT INTO shipments (order_id) VALUES ($1)", [rows[0].id]);
      return { ok: true };
    });
    res.json(result);
  });

  router.post("/refund", async (req, res) => {
    const event = parseEvent(req);
    const refund = event?.payload?.refund?.entity;
    if (event?.event !== "refund.processed" || !refund) return res.json({ ignored: true });

    // Only full refunds are supported, and only a paid order can become refunded.
    const { rows } = await db.query(
      `UPDATE orders SET status = 'refunded'
       WHERE payment_id = $1 AND total_paise = $2 AND status = 'paid' RETURNING id`,
      [refund.payment_id, refund.amount],
    );
    res.json({ ok: true, changed: rows.length === 1 });
  });

  return router;
}
