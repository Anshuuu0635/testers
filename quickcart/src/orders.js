import { Router } from "express";
import { z } from "zod";
import { address, HttpError, parseId, phone } from "./http.js";

const DeliveryChanges = z.object({ address: address.optional(), phone: phone.optional() }).strict();
const FIELDS = "id, user_id, total_paise, status, address, phone";

export function orderRoutes(db) {
  const router = Router();

  router.get("/", async (req, res) => {
    const { rows } = await db.query(`SELECT ${FIELDS} FROM orders WHERE user_id = $1 ORDER BY id`, [
      req.userId,
    ]);
    res.json(rows);
  });

  router.get("/:id", async (req, res) => {
    const { rows } = await db.query(`SELECT ${FIELDS} FROM orders WHERE id = $1 AND user_id = $2`, [
      parseId(req.params.id),
      req.userId,
    ]);
    if (!rows.length) throw new HttpError(404, "Order not found");
    res.json(rows[0]);
  });

  router.patch("/:id", async (req, res) => {
    const changes = Object.entries(DeliveryChanges.parse(req.body));
    if (!changes.length) throw new HttpError(400, "Nothing to change");
    const assignments = changes.map(([field], i) => `${field} = $${i + 3}`).join(", ");
    const { rows } = await db.query(
      `UPDATE orders SET ${assignments} WHERE id = $1 AND user_id = $2 RETURNING ${FIELDS}`,
      [parseId(req.params.id), req.userId, ...changes.map(([, value]) => value)],
    );
    if (!rows.length) throw new HttpError(404, "Order not found");
    res.json(rows[0]);
  });

  return router;
}
