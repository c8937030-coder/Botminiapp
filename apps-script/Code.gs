const UPSTREAM = "https://old-bot-3iws.onrender.com";
const PARENT_ORIGIN = "https://c8937030-coder.github.io";

const ROUTES = {
  auth:   { method: "post", path: "/api/rekbot/miniapp/auth" },
  data:   { method: "get",  path: "/api/rekbot/miniapp/data" },
  select: { method: "post", path: "/api/rekbot/miniapp/select" }
};

function doGet() {
  return HtmlService.createHtmlOutput("RekBot bridge is online.")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Apps Script HTML Service uses nested sandbox frames. The parent submits a
// form to this web app; the response page posts the result to window.top.
function doPost(e) {
  const params = (e && e.parameter) || {};
  const id = String(params.id || "");
  let result;

  if (!id || id.length > 80) {
    result = { status: 400, data: { ok: false, error: "invalid_request_id" } };
  } else {
    try {
      let payload = params.payload ? JSON.parse(params.payload) : {};
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) payload = {};
      result = proxyRequest(String(params.action || ""), payload, String(params.token || ""));
    } catch (error) {
      result = { status: 400, data: { ok: false, error: "invalid_payload" } };
    }
  }

  const message = { type: "rekbot-api-response", id: id, result: result };
  const messageJson = JSON.stringify(message)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");

  const template = HtmlService.createTemplateFromFile("Bridge");
  template.messageJson = messageJson;
  return template.evaluate()
    .setTitle("RekBot API response")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Fixed upstream routes only; this is not an arbitrary URL proxy.
function proxyRequest(action, payload, token) {
  const route = ROUTES[action];
  if (!route) return { status: 404, data: { ok: false, error: "not_found" } };

  const headers = {};
  if (token) headers.Authorization = "Bearer " + String(token);
  const options = {
    method: route.method,
    headers: headers,
    muteHttpExceptions: true,
    followRedirects: true
  };
  if (route.method === "post") {
    options.contentType = "application/json";
    options.payload = JSON.stringify(payload || {});
  }

  try {
    const response = UrlFetchApp.fetch(UPSTREAM + route.path, options);
    let data;
    try {
      data = JSON.parse(response.getContentText());
    } catch (error) {
      data = { ok: false, error: "invalid_upstream_response" };
    }
    return { status: response.getResponseCode(), data: data };
  } catch (error) {
    console.error("RekBot upstream request failed: " + error);
    return { status: 502, data: { ok: false, error: "upstream_unavailable" } };
  }
}