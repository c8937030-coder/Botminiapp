// Restricted same-origin bridge for RekBot Mini App.
// Only the three Mini App endpoints are forwarded to the fixed Render origin.
const UPSTREAM = "https://old-bot-3iws.onrender.com";
const ALLOWED_ORIGIN = "https://c8937030-coder.github.io";
const ACTIONS = {
  auth: { method: "POST", path: "/api/rekbot/miniapp/auth" },
  data: { method: "GET", path: "/api/rekbot/miniapp/data" },
  select: { method: "POST", path: "/api/rekbot/miniapp/select" }
};

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || "";
  if (origin !== ALLOWED_ORIGIN) {
    return res.status(403).json({ ok: false, error: "origin_denied" });
  }

  res.setHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") return res.status(204).end();

  const action = Array.isArray(req.query.action) ? req.query.action[0] : req.query.action;
  const route = ACTIONS[action];
  if (!route || req.method !== route.method) {
    return res.status(404).json({ ok: false, error: "not_found" });
  }

  const headers = {};
  if (req.headers.authorization) headers.Authorization = req.headers.authorization;
  if (req.headers["content-type"]) headers["Content-Type"] = req.headers["content-type"];

  const init = { method: route.method, headers, cache: "no-store" };
  if (route.method === "POST") {
    init.body = typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
    if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
  }

  try {
    const upstream = await fetch(UPSTREAM + route.path, init);
    const body = await upstream.text();
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    return res.send(body);
  } catch (error) {
    return res.status(502).json({ ok: false, error: "upstream_unavailable" });
  }
}
