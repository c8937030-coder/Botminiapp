const UPSTREAM = "https://old-bot-3iws.onrender.com";
const PARENT_ORIGIN = "https://c8937030-coder.github.io";

const ROUTES = {
  auth:   { method: "post", path: "/api/rekbot/miniapp/auth" },
  data:   { method: "get",  path: "/api/rekbot/miniapp/data" },
  select: { method: "post", path: "/api/rekbot/miniapp/select" },
  stats:        { method: "get",  path: "/api/rekbot/miniapp/stats" },
  participants: { method: "get",  path: "/api/rekbot/miniapp/participants" },
  profile:      { method: "post", path: "/api/rekbot/miniapp/profile" },
  avatar:       { method: "get",  path: "/api/rekbot/miniapp/avatar" },
  bot_name:     { method: "post", path: "/api/rekbot/miniapp/bot-name" },
  quest_data:   { method: "get",  path: "/api/questbot/miniapp/v2/data" },
  quest_create: { method: "post", path: "/api/questbot/miniapp/v2/offers/create" },
  quest_reroll: { method: "post", path: "/api/questbot/miniapp/v2/offers/reroll" },
  quest_accept: { method: "post", path: "/api/questbot/miniapp/v2/quests/accept" }
};

const GITHUB_OWNER = "c8937030-coder";
const GITHUB_REPO = "Botminiapp";
const GITHUB_BRANCH = "main";
const GITHUB_TOKEN_PROPERTY = "GITHUB_TOKEN";
const BADGE_CODES = [
  "promoter_junior",
  "promoter_middle",
  "promoter_overdrive",
  "promoter_first_round",
  "recruit_10",
  "recruit_25",
  "recruit_50",
  "recruit_100",
  "daily_points_50",
  "daily_points_100",
  "daily_invite_5",
  "daily_invite_10",
  "new_job",
  "first_fail",
  "black_mage",
  "hate_you",
  "im_hurrying",
  "third_fail",
  "tenth_fail",
  "efficient",
  "extra_active",
  "communicative",
  "quality",
  "chaos",
  "not_on_my_watch",
  "hardcorer",
  "close_call",
  "hult_crown",
  "top_quest",
  "loh",
  "owner",
  "creator"
];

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
      const action = String(params.action || "");
      const token = String(params.token || "");

      if (action === "upload_art") {
        result = uploadBadgeArt(payload, token);
      } else if (action === "delete_art") {
        result = deleteBadgeArt(payload, token);
      } else if (action === "upload_bot_avatar") {
        result = uploadBotAvatar(payload, token);
      } else {
        result = proxyRequest(action, payload, token);
      }
    } catch (error) {
      console.error("Bridge request failed: " + error);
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

// Verify the short-lived owner token through the existing protected data API.
// The GitHub token stays in Apps Script Properties and is never sent to the page.
function verifyArtManager(token) {
  if (!token) return false;
  const check = proxyRequest("data", {}, token);
  return check.status === 200 && check.data && check.data.ok === true && String(check.data.user_id) === "8318167529";
}

function githubRequest_(method, path, body) {
  const token = PropertiesService.getScriptProperties().getProperty(GITHUB_TOKEN_PROPERTY);
  if (!token) throw new Error("github_token_not_configured");

  const options = {
    method: method,
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    },
    muteHttpExceptions: true
  };
  if (body) {
    options.contentType = "application/json";
    options.payload = JSON.stringify(body);
  }
  const response = UrlFetchApp.fetch("https://api.github.com" + path, options);
  return {
    status: response.getResponseCode(),
    text: response.getContentText()
  };
}

function getBadgeArtFile_(code, extension) {
  const path = "assets/badges/uploads/" + code + "." + extension;
  const apiPath = "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO +
    "/contents/" + path.split("/").map(encodeURIComponent).join("/") +
    "?ref=" + encodeURIComponent(GITHUB_BRANCH);
  const response = githubRequest_("get", apiPath);
  if (response.status === 404) return { path: path, sha: null };
  if (response.status !== 200) throw new Error("github_lookup_failed_" + response.status);
  const data = JSON.parse(response.text);
  return { path: path, sha: data.sha || null };
}

function deleteBadgeArtFile_(file, code) {
  if (!file || !file.sha) return false;
  const apiPath = "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO +
    "/contents/" + file.path.split("/").map(encodeURIComponent).join("/");
  const response = githubRequest_("delete", apiPath, {
    message: "Remove replaced badge art: " + code,
    sha: file.sha,
    branch: GITHUB_BRANCH
  });
  if (response.status !== 200) {
    throw new Error("github_delete_failed_" + response.status);
  }
  return true;
}

function uploadBadgeArt(payload, token) {
  if (!verifyArtManager(token)) {
    return { status: 403, data: { ok: false, error: "access_denied" } };
  }

  const code = String(payload.code || "");
  if (BADGE_CODES.indexOf(code) === -1) {
    return { status: 400, data: { ok: false, error: "unknown_badge" } };
  }

  const content = String(payload.contentBase64 || "");
  // PNG and JPEG, maximum 4 MB raw (approximately 5.4 MB after base64 encoding).
  if (!content || content.length > 5600000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
    return { status: 413, data: { ok: false, error: "invalid_or_too_large_image" } };
  }
  const extension = content.startsWith("iVBORw0KGgo") ? "png"
    : content.startsWith("/9j/") ? "jpg" : "";
  if (!extension) {
    return { status: 400, data: { ok: false, error: "unsupported_image_format" } };
  }

  try {
    const file = getBadgeArtFile_(code, extension);
    const otherExtension = extension === "png" ? "jpg" : "png";
    const oldOtherFile = getBadgeArtFile_(code, otherExtension);
    const apiPath = "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO +
      "/contents/" + file.path.split("/").map(encodeURIComponent).join("/");
    const body = {
      message: "Upload shared badge art: " + code,
      content: content,
      branch: GITHUB_BRANCH
    };
    if (file.sha) body.sha = file.sha;

    const response = githubRequest_("put", apiPath, body);
    if (response.status !== 200 && response.status !== 201) {
      console.error("GitHub upload failed: " + response.status + " " + response.text.slice(0, 500));
      return { status: 502, data: { ok: false, error: "github_upload_failed_" + response.status } };
    }

    // Keep only one shared format for this badge, so stale art cannot override a replacement.
    if (oldOtherFile.sha) deleteBadgeArtFile_(oldOtherFile, code);

    return {
      status: 200,
      data: {
        ok: true,
        code: code,
        path: file.path,
        format: extension,
        imageUrl: "./" + file.path
      }
    };
  } catch (error) {
    const message = String(error && error.message || error);
    console.error("Badge art upload failed: " + message);
    return {
      status: message === "github_token_not_configured" ? 503 : 502,
      data: { ok: false, error: /^[a-z0-9_]+$/.test(message) ? message : "art_upload_failed" }
    };
  }
}

function deleteBadgeArt(payload, token) {
  if (!verifyArtManager(token)) {
    return { status: 403, data: { ok: false, error: "access_denied" } };
  }

  const code = String(payload.code || "");
  if (BADGE_CODES.indexOf(code) === -1) {
    return { status: 400, data: { ok: false, error: "unknown_badge" } };
  }

  try {
    const pngFile = getBadgeArtFile_(code, "png");
    const jpgFile = getBadgeArtFile_(code, "jpg");
    const removedPng = deleteBadgeArtFile_(pngFile, code);
    const removedJpg = deleteBadgeArtFile_(jpgFile, code);
    return {
      status: 200,
      data: { ok: true, removed: removedPng || removedJpg, code: code }
    };
  } catch (error) {
    const message = String(error && error.message || error);
    console.error("Badge art delete failed: " + message);
    return {
      status: message === "github_token_not_configured" ? 503 : 502,
      data: { ok: false, error: message === "github_token_not_configured" ? message : "art_delete_failed" }
    };
  }
}


function getBotAvatarFile_(extension) {
  const path = "assets/profile/bot-avatar." + extension;
  const apiPath = "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO +
    "/contents/" + path.split("/").map(encodeURIComponent).join("/") +
    "?ref=" + encodeURIComponent(GITHUB_BRANCH);
  const response = githubRequest_("get", apiPath);
  if (response.status === 404) return { path: path, sha: null };
  if (response.status !== 200) throw new Error("github_lookup_failed_" + response.status);
  const data = JSON.parse(response.text);
  return { path: path, sha: data.sha || null };
}

function deleteBotAvatarFile_(file) {
  if (!file || !file.sha) return false;
  const apiPath = "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO +
    "/contents/" + file.path.split("/").map(encodeURIComponent).join("/");
  const response = githubRequest_("delete", apiPath, {
    message: "Remove replaced AdminRatingBot profile artwork",
    sha: file.sha,
    branch: GITHUB_BRANCH
  });
  if (response.status !== 200) throw new Error("github_delete_failed_" + response.status);
  return true;
}

function uploadBotAvatar(payload, token) {
  if (!verifyArtManager(token)) {
    return { status: 403, data: { ok: false, error: "access_denied" } };
  }
  const content = String(payload.contentBase64 || "");
  if (!content || content.length > 5600000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
    return { status: 413, data: { ok: false, error: "invalid_or_too_large_image" } };
  }
  const extension = content.startsWith("iVBORw0KGgo") ? "png"
    : content.startsWith("/9j/") ? "jpg" : "";
  if (!extension) {
    return { status: 400, data: { ok: false, error: "unsupported_image_format" } };
  }
  try {
    const file = getBotAvatarFile_(extension);
    const other = getBotAvatarFile_(extension === "png" ? "jpg" : "png");
    const apiPath = "/repos/" + GITHUB_OWNER + "/" + GITHUB_REPO +
      "/contents/" + file.path.split("/").map(encodeURIComponent).join("/");
    const body = {
      message: "Update shared AdminRatingBot profile artwork",
      content: content,
      branch: GITHUB_BRANCH
    };
    if (file.sha) body.sha = file.sha;
    const response = githubRequest_("put", apiPath, body);
    if (response.status !== 200 && response.status !== 201) {
      console.error("Bot avatar upload failed: " + response.status + " " + response.text.slice(0, 500));
      return { status: 502, data: { ok: false, error: "github_upload_failed_" + response.status } };
    }
    if (other.sha) deleteBotAvatarFile_(other);
    return {
      status: 200,
      data: { ok: true, path: file.path, format: extension, imageUrl: "./" + file.path }
    };
  } catch (error) {
    const message = String(error && error.message || error);
    console.error("Bot avatar upload failed: " + message);
    return {
      status: message === "github_token_not_configured" ? 503 : 502,
      data: { ok: false, error: /^[a-z0-9_]+$/.test(message) ? message : "bot_avatar_upload_failed" }
    };
  }
}
