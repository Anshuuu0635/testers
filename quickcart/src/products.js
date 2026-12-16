import { Router } from "express";
import { HttpError } from "./http.js";

const SORTABLE = ["name", "price_paise", "stock"];

export function productRoutes(db) {
  const router = Router();

  router.get("/", async (req, res) => {
    const sort = req.query.sort ?? "name";
    if (!SORTABLE.includes(sort)) throw new HttpError(400, "Cannot sort by that");
    const { rows } = await db.query(
      `SELECT id, name, price_paise, stock FROM products ORDER BY ${sort}`,
    );
    res.json(rows);
  });

  return router;
}
