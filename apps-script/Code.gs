const UPSTREAM = "https://old-bot-3iws.onrender.com";

const ROUTES = {
  auth:   { method: "post", path: "/api/rekbot/miniapp/auth" },
  data:   { method: "get",  path: "/api/rekbot/miniapp/data" },
  select: { method: "post", path: "/api/rekbot/miniapp/select" }
};

function doGet() {
  return HtmlService
    .createHtmlOutputFromFile("Bridge")
    .setTitle("RekBot connection")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Called only by the Bridge.html iframe through google.script.run.
// This is deliberately NOT a general-purpose URL proxy.
function proxyRequest(action, payload, token) {
  const route = ROUTES[action];
  if (!route) {
    return { status: 404, data: { ok: false, error: "not_found" } };
  }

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
    const text = response.getContentText();
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = { ok: false, error: "invalid_upstream_response" };
    }
    return { status: response.getResponseCode(), data: data };
  } catch (e) {
    return {
      status: 502,
      data: { ok: false, error: "upstream_unavailable" }
    };
  }
}
