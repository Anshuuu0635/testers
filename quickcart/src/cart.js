import { Router } from "express";
import { HttpError, parseId, quantity } from "./http.js";

export function cartRoutes(db) {
  const router = Router();

  router.get("/", async (req, res) => {
    const { rows } = await db.query(
      "SELECT product_id, qty, unit_price_paise FROM cart_items WHERE user_id = $1 ORDER BY product_id",
      [req.userId],
    );
    res.json(rows);
  });

  router.post("/items", async (req, res) => {
    const productId = parseId(req.body?.productId);
    const qty = quantity.parse(req.body.qty);
    const { rows } = await db.query("SELECT price_paise FROM products WHERE id = $1", [productId]);
    if (!rows.length) throw new HttpError(404, "Unknown product");
    await db.query(
      `INSERT INTO cart_items (user_id, product_id, qty, unit_price_paise) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, product_id) DO UPDATE SET qty = EXCLUDED.qty`,
      [req.userId, productId, qty, rows[0].price_paise],
    );
    res.status(201).json({ productId, qty });
  });

  router.patch("/items/:productId", async (req, res) => {
    const productId = parseId(req.params.productId);
    const qty = quantity.parse(req.body?.qty);
    const { rows } = await db.query(
      "UPDATE cart_items SET qty = $1 WHERE user_id = $2 AND product_id = $3 RETURNING qty",
      [qty, req.userId, productId],
    );
    if (!rows.length) throw new HttpError(404, "Not in cart");
    res.json({ productId, qty });
  });

  return router;
}
