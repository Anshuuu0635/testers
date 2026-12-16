import { Router } from "express";
import { z } from "zod";
import { config } from "./config.js";
import { createGatewayOrder } from "./gateway.js";
import { address, HttpError, phone } from "./http.js";

const Checkout = z.object({ address, phone, coupon: z.string().max(40).optional() });

export function checkoutRoutes(db) {
  const router = Router();

  router.post("/", async (req, res) => {
    const input = Checkout.parse(req.body);
    // One transaction: if any step fails, the cart, stock and coupon all go back to how they were.
    const order = await db.transaction(async (tx) => {
      const { rows: items } = await tx.query(
        "DELETE FROM cart_items WHERE user_id = $1 RETURNING product_id, qty",
        [req.userId],
      );
      if (!items.length) throw new HttpError(400, "Cart is empty");
      items.sort((a, b) => a.product_id - b.product_id);

      let total = 0;
      for (const item of items) {
        const { rows } = await tx.query(
          "UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING price_paise",
          [item.qty, item.product_id],
        );
        if (!rows.length) throw new HttpError(409, "Out of stock");
        total += rows[0].price_paise * item.qty;
      }

      if (input.coupon) {
        const { rows } = await tx.query(
          "UPDATE coupons SET used = true WHERE code = $1 AND used = false RETURNING discount_paise, min_total_paise",
          [input.coupon],
        );
        if (!rows.length) throw new HttpError(409, "Coupon not available");
        if (total < rows[0].min_total_paise) throw new HttpError(400, "Order too small for this coupon");
        total = Math.max(0, total - rows[0].discount_paise);
      }

      const { rows } = await tx.query(
        `INSERT INTO orders (user_id, total_paise, address, phone, gateway_order_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, total_paise, status, gateway_order_id`,
        [req.userId, total, input.address, input.phone, createGatewayOrder()],
      );
      for (const item of items) {
        await tx.query("INSERT INTO order_items VALUES ($1, $2, $3)", [rows[0].id, item.product_id, item.qty]);
      }
      return rows[0];
    });
    res.status(201).json({ ...order, gateway_key_id: config.keyId });
  });

  return router;
}
