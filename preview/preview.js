(() => {
  // userscript/src/core/py.ts
  function truncInt(value) {
    return value < 0 ? Math.ceil(value) : Math.floor(value);
  }
  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    if (value < min) return min;
    if (value > max) return max;
    return value;
  }
  var MD5_K = (() => {
    const table = new Uint32Array(64);
    for (let i = 0; i < 64; i += 1) {
      table[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
    }
    return table;
  })();

  // userscript/src/core/answerParser.ts
  var REFERENCE_WORDS = [
    "para",
    "paragraph",
    "section",
    "chapter",
    "line",
    "fig",
    "figure",
    "table",
    "page",
    "step",
    "unit",
    "column",
    "appendix",
    "exhibit"
  ];
  var REFERENCE_WORD_GUARD = `(?<!\\b(?:${REFERENCE_WORDS.map(
    (word) => word.split("").map((char) => `[${char.toLowerCase()}${char.toUpperCase()}]`).join("")
  ).join("|")})\\.?\\s)`;

  // userscript/src/core/accuracyControl.ts
  var DefaultAccuracyRng = class {
    next() {
      return Math.random();
    }
    pick(values) {
      return values[Math.floor(this.next() * values.length)];
    }
    sampleRange(n, k) {
      const pool = Array.from({ length: Math.max(0, n) }, (_, index) => index);
      const count = clamp(truncInt(k), 0, pool.length);
      for (let i = 0; i < count; i += 1) {
        const j = i + Math.floor(this.next() * (pool.length - i));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool.slice(0, count);
    }
  };
  var defaultAccuracyRng = new DefaultAccuracyRng();

  // userscript/src/core/gm.ts
  function hasGm() {
    return typeof GM_xmlhttpRequest === "function";
  }
  function hasGmStorage() {
    return typeof GM_getValue === "function" && typeof GM_setValue === "function" && typeof GM_deleteValue === "function";
  }
  var memoryStore = /* @__PURE__ */ new Map();
  function memoryGet(key, fallback) {
    return memoryStore.has(key) ? memoryStore.get(key) : fallback;
  }
  function cloneForStorage(value) {
    if (value === void 0) return void 0;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch {
      return value;
    }
  }
  var defaultAdapter = {
    getValue(key, fallback) {
      if (hasGmStorage()) {
        try {
          return GM_getValue(key, fallback);
        } catch {
          return fallback;
        }
      }
      return memoryGet(key, fallback);
    },
    setValue(key, value) {
      if (hasGmStorage()) {
        GM_setValue(key, value);
        return;
      }
      memoryStore.set(key, cloneForStorage(value));
    },
    deleteValue(key) {
      if (hasGmStorage()) {
        GM_deleteValue(key);
        return;
      }
      memoryStore.delete(key);
    },
    listValues() {
      if (hasGmStorage()) {
        try {
          return GM_listValues() ?? [];
        } catch {
          return [];
        }
      }
      return [...memoryStore.keys()];
    },
    registerMenuCommand(name, callback) {
      if (typeof GM_registerMenuCommand === "function") {
        try {
          return GM_registerMenuCommand(name, callback);
        } catch {
          return void 0;
        }
      }
      return void 0;
    },
    request(details) {
      if (hasGm()) return GM_xmlhttpRequest(details);
      return fetchFallback(details);
    },
    pageWindow() {
      if (typeof unsafeWindow !== "undefined" && unsafeWindow) return unsafeWindow;
      if (typeof window !== "undefined") return window;
      return null;
    }
  };
  var activeAdapter = null;
  function getGmAdapter() {
    return activeAdapter ?? defaultAdapter;
  }
  function gmGetValue(key, fallback) {
    try {
      return getGmAdapter().getValue(key, fallback);
    } catch {
      return fallback;
    }
  }
  function gmSetValue(key, value) {
    getGmAdapter().setValue(key, value);
  }
  function gmRegisterMenuCommand(name, callback) {
    try {
      return getGmAdapter().registerMenuCommand(name, callback);
    } catch {
      return void 0;
    }
  }
  function getPageWindow() {
    try {
      return getGmAdapter().pageWindow();
    } catch {
      return typeof window !== "undefined" ? window : null;
    }
  }
  function fetchFallback(details) {
    const controller = new AbortController();
    let timer = null;
    if (details.timeout && details.timeout > 0) {
      timer = setTimeout(() => controller.abort(), details.timeout);
    }
    const method = (details.method ?? "GET").toUpperCase();
    const init = {
      method,
      headers: details.headers,
      body: method === "GET" || method === "HEAD" ? void 0 : details.data,
      signal: controller.signal
    };
    void (async () => {
      try {
        const response = await fetch(details.url, init);
        const responseType = details.responseType ?? "text";
        let payload;
        let text = "";
        if (responseType === "arraybuffer") {
          payload = await response.arrayBuffer();
          text = "";
        } else if (responseType === "blob") {
          payload = await response.blob();
          text = "";
        } else {
          text = await response.text();
          payload = text;
        }
        const result = {
          status: response.status,
          statusText: response.statusText,
          readyState: 4,
          finalUrl: response.url,
          response: payload,
          responseText: text
        };
        details.onload?.(result);
      } catch (error) {
        if (controller.signal.aborted) {
          details.ontimeout?.({ status: 0, statusText: "timeout", readyState: 4 });
        } else {
          details.onerror?.({
            status: 0,
            statusText: "error",
            readyState: 4,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    })();
    return {
      abort() {
        if (timer !== null) clearTimeout(timer);
        controller.abort();
      }
    };
  }

  // userscript/src/core/config.ts
  var DEFAULT_CONFIG = {
    api_key: "",
    base_url: "",
    model: "",
    max_tokens: 32768,
    temperature: 0.1,
    record_score_threshold: 70,
    score_threshold: 80,
    target_accuracy: "100",
    skip_record_mode: "off",
    token_full: "",
    debug_mode: false,
    screenshot: false,
    answer_api_enabled: true,
    answer_api_cache: true,
    answer_api_host: "",
    answer_api_secret: "",
    answer_api_open_id: "",
    answer_api_timeout: 30,
    stt_enabled: false,
    stt_engine: "openai",
    stt_base_url: "",
    stt_api_key: "",
    stt_model: "whisper-1",
    stt_tencent_app_id: "",
    stt_tencent_secret_id: "",
    stt_tencent_secret_key: "",
    stt_tencent_engine_type: "16k_en",
    tts_engine: "off",
    tts_base_url: "",
    tts_api_key: "",
    tts_model: "tts-1",
    tts_voice: "alloy",
    tts_custom_url: "",
    auto_submit: true,
    video_playback_rate: 2,
    task_interval_seconds: 30,
    answer_review_pass: true,
    exclude_ungraded: false,
    vocab_record_enabled: true
  };
  function isAiConfigured(config2) {
    if (!config2) return false;
    return Boolean(
      String(config2.base_url ?? "").trim() && String(config2.api_key ?? "").trim() && String(config2.model ?? "").trim()
    );
  }

  // userscript/src/core/crypto.ts
  var B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var B64_LOOKUP = (() => {
    const table = {};
    for (let i = 0; i < B64_ALPHABET.length; i += 1) table[B64_ALPHABET[i]] = i;
    table["-"] = 62;
    table["_"] = 63;
    return table;
  })();
  var SHA256_K = new Uint32Array([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  var AES_SBOX = new Uint8Array([
    99,
    124,
    119,
    123,
    242,
    107,
    111,
    197,
    48,
    1,
    103,
    43,
    254,
    215,
    171,
    118,
    202,
    130,
    201,
    125,
    250,
    89,
    71,
    240,
    173,
    212,
    162,
    175,
    156,
    164,
    114,
    192,
    183,
    253,
    147,
    38,
    54,
    63,
    247,
    204,
    52,
    165,
    229,
    241,
    113,
    216,
    49,
    21,
    4,
    199,
    35,
    195,
    24,
    150,
    5,
    154,
    7,
    18,
    128,
    226,
    235,
    39,
    178,
    117,
    9,
    131,
    44,
    26,
    27,
    110,
    90,
    160,
    82,
    59,
    214,
    179,
    41,
    227,
    47,
    132,
    83,
    209,
    0,
    237,
    32,
    252,
    177,
    91,
    106,
    203,
    190,
    57,
    74,
    76,
    88,
    207,
    208,
    239,
    170,
    251,
    67,
    77,
    51,
    133,
    69,
    249,
    2,
    127,
    80,
    60,
    159,
    168,
    81,
    163,
    64,
    143,
    146,
    157,
    56,
    245,
    188,
    182,
    218,
    33,
    16,
    255,
    243,
    210,
    205,
    12,
    19,
    236,
    95,
    151,
    68,
    23,
    196,
    167,
    126,
    61,
    100,
    93,
    25,
    115,
    96,
    129,
    79,
    220,
    34,
    42,
    144,
    136,
    70,
    238,
    184,
    20,
    222,
    94,
    11,
    219,
    224,
    50,
    58,
    10,
    73,
    6,
    36,
    92,
    194,
    211,
    172,
    98,
    145,
    149,
    228,
    121,
    231,
    200,
    55,
    109,
    141,
    213,
    78,
    169,
    108,
    86,
    244,
    234,
    101,
    122,
    174,
    8,
    186,
    120,
    37,
    46,
    28,
    166,
    180,
    198,
    232,
    221,
    116,
    31,
    75,
    189,
    139,
    138,
    112,
    62,
    181,
    102,
    72,
    3,
    246,
    14,
    97,
    53,
    87,
    185,
    134,
    193,
    29,
    158,
    225,
    248,
    152,
    17,
    105,
    217,
    142,
    148,
    155,
    30,
    135,
    233,
    206,
    85,
    40,
    223,
    140,
    161,
    137,
    13,
    191,
    230,
    66,
    104,
    65,
    153,
    45,
    15,
    176,
    84,
    187,
    22
  ]);
  var AES_INV_SBOX = (() => {
    const table = new Uint8Array(256);
    for (let i = 0; i < 256; i += 1) table[AES_SBOX[i]] = i;
    return table;
  })();

  // userscript/src/api/token.ts
  var PLACEHOLDER_OPEN_ID = "0".repeat(32);
  var COOKIE_NAME = "jwt";
  var LEGACY_STORAGE_KEY = "__token";
  var PORTAL_STORAGE_KEY = "PORTAL_STATE_PERSISTENT";
  var LEGACY_KEYS = ["rt", "jwt", "rtExpire", "jwtExpire"];
  function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }
  function safeUnquote(text) {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  }
  function readStorageJson(storage, key) {
    if (!storage) return null;
    try {
      const raw = storage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return isPlainObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  function writeStorageJson(storage, key, value) {
    if (!storage) return;
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
    }
  }
  function storageOf(win) {
    try {
      return win?.localStorage ?? null;
    } catch {
      return null;
    }
  }
  function parseAuthToken(raw) {
    let parsed = isPlainObject(raw) ? raw : null;
    let token = parsed !== null ? "" : String(raw ?? "").trim();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (parsed !== null || !token) break;
      let decoded;
      try {
        decoded = JSON.parse(token);
      } catch {
        if (token.length >= 2 && token[0] === token[token.length - 1] && ['"', "'"].includes(token[0])) {
          token = token.slice(1, -1).trim();
          continue;
        }
        break;
      }
      if (typeof decoded === "string") {
        token = decoded.trim();
      } else if (isPlainObject(decoded)) {
        parsed = decoded;
      } else {
        break;
      }
    }
    if (parsed !== null) {
      const tokenInfo = isPlainObject(parsed.tokenInfo) ? parsed.tokenInfo : {};
      let jwt = parsed.jwt || parsed.Authorization;
      if (!jwt && tokenInfo.jwt) jwt = tokenInfo.jwt;
      if (typeof jwt === "string" && jwt.toLowerCase().startsWith("bearer ")) {
        jwt = jwt.slice(7).trim();
      }
      if (typeof jwt !== "string" || jwt.split(".").length !== 3) {
        return [null, null];
      }
      const hasLegacyShape = LEGACY_KEYS.every((key) => key in parsed);
      return [hasLegacyShape ? JSON.stringify(parsed) : null, jwt];
    }
    if (token.toLowerCase().startsWith("bearer ")) token = token.slice(7).trim();
    if (token.split(".").length === 3 && token.split(".").every(Boolean)) {
      return [null, token];
    }
    return [null, null];
  }
  function portalJwt(portal) {
    if (!portal) return "";
    const authorization = portal.Authorization;
    if (typeof authorization === "string" && authorization) return authorization;
    const tokenInfo = isPlainObject(portal.tokenInfo) ? portal.tokenInfo : {};
    const jwt = tokenInfo.jwt;
    return typeof jwt === "string" ? jwt : "";
  }
  function legacyJwt(legacy) {
    if (!legacy) return "";
    return typeof legacy.jwt === "string" ? legacy.jwt : "";
  }
  function readCookieValue(win, name) {
    try {
      const cookie = win?.document?.cookie ?? "";
      for (const part of cookie.split(";")) {
        const index = part.indexOf("=");
        if (index < 0) continue;
        if (part.slice(0, index).trim() !== name) continue;
        let value = part.slice(index + 1).trim();
        value = safeUnquote(value);
        if (value.length >= 2 && value[0] === value[value.length - 1] && ['"', "'"].includes(value[0])) {
          value = value.slice(1, -1);
        }
        return value;
      }
    } catch {
      return "";
    }
    return "";
  }
  function readLiveToken(win) {
    const target = win === void 0 ? getPageWindow() : win;
    const storage = storageOf(target);
    const legacy = readStorageJson(storage, LEGACY_STORAGE_KEY);
    const portal = readStorageJson(storage, PORTAL_STORAGE_KEY);
    return legacyJwt(legacy) || portalJwt(portal) || readCookieValue(target, COOKIE_NAME);
  }
  function syncAuthState(win, configToken) {
    const target = win === void 0 ? getPageWindow() : win;
    const storage = storageOf(target);
    const [configuredLegacy, configuredJwt] = parseAuthToken(configToken);
    let legacy = readStorageJson(storage, LEGACY_STORAGE_KEY);
    const portal = readStorageJson(storage, PORTAL_STORAGE_KEY) ?? {};
    const cookieJwt = readCookieValue(target, COOKIE_NAME);
    const liveJwt = legacyJwt(legacy);
    const savedPortalJwt = portalJwt(portal);
    const existingJwt = liveJwt || savedPortalJwt || cookieJwt || "";
    let jwt = existingJwt || configuredJwt || "";
    let source = liveJwt ? "legacy" : savedPortalJwt ? "portal" : cookieJwt ? "cookie" : configuredJwt ? "configured" : "none";
    if (!existingJwt && configuredLegacy) {
      try {
        const parsed = JSON.parse(configuredLegacy);
        if (isPlainObject(parsed)) {
          legacy = parsed;
          if (typeof parsed.jwt === "string") jwt = parsed.jwt || jwt;
          source = "configured-legacy";
          writeStorageJson(storage, LEGACY_STORAGE_KEY, parsed);
        }
      } catch {
      }
    }
    if (jwt) {
      if (!savedPortalJwt) {
        const tokenInfo = isPlainObject(portal.tokenInfo) ? { ...portal.tokenInfo } : {};
        portal.Authorization = jwt;
        tokenInfo.jwt = jwt;
        portal.tokenInfo = tokenInfo;
        writeStorageJson(storage, PORTAL_STORAGE_KEY, portal);
      }
      if (!cookieJwt) {
        try {
          if (target?.document) {
            target.document.cookie = `${COOKIE_NAME}=${jwt}; domain=.unipus.cn; path=/; Secure; SameSite=None`;
          }
        } catch {
        }
      }
    }
    return {
      jwt,
      source,
      hasLegacy: Boolean(legacy && typeof legacy.jwt === "string" && legacy.jwt),
      hasPortal: Boolean(portal.Authorization || isPlainObject(portal.tokenInfo) && portal.tokenInfo.jwt)
    };
  }

  // userscript/src/ui/setupWizard.ts
  var SETUP_STORAGE_KEY = "unipus.setup.v1";
  var SETUP_HOST_ID = "unipus-setup-host";
  var SETUP_DONE_VALUE = { done: true, version: 1 };
  var SETUP_DONE_LOCAL_KEY = "unipus.scriptcat.setup.done";
  var SETUP_DONE_COOKIE = "unipus_scriptcat_setup_done";
  var WIZARD_LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><defs><linearGradient id="ucs-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#4F8BFF"/><stop offset="52%" stop-color="#6C5CE7"/><stop offset="100%" stop-color="#B45CFF"/></linearGradient><linearGradient id="ucs-shine" x1="10" y1="8" x2="36" y2="33" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs><rect width="64" height="64" rx="17" fill="url(#ucs-bg)"/><circle cx="20" cy="15" r="17" fill="url(#ucs-shine)"/><path d="M15.5 17V32.5C15.5 41.3 21.3 47.5 28.8 47.5C36.3 47.5 42.1 41.3 42.1 32.5V17" stroke="#FFFFFF" stroke-width="7.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M49.8 9.8L52.5 16.3L59 19L52.5 21.7L49.8 28.2L47.1 21.7L40.6 19L47.1 16.3Z" fill="#FFD86B"/><circle cx="50" cy="19" r="1.7" fill="#FFFFFF" fill-opacity="0.9"/></svg>';
  var AI_PROVIDER_PRESETS = [
    { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    {
      id: "siliconflow",
      label: "\u7845\u57FA\u6D41\u52A8 SiliconFlow",
      baseUrl: "https://api.siliconflow.cn/v1",
      model: "deepseek-ai/DeepSeek-V3"
    },
    {
      id: "dashscope",
      label: "\u963F\u91CC\u4E91\u767E\u70BC DashScope",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: "qwen-plus"
    },
    { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    {
      id: "openrouter",
      label: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "openai/gpt-4o-mini"
    },
    { id: "custom", label: "\u81EA\u5B9A\u4E49 / \u4E2D\u8F6C\u7AD9\uFF08OpenAI \u517C\u5BB9\uFF09", baseUrl: "", model: "" }
  ];
  var SPEED_OPTIONS = ["1", "1.5", "2", "3", "4"];
  function resolveWin(win) {
    if (win) return win;
    return typeof window !== "undefined" ? window : null;
  }
  function resolveDoc(doc, win) {
    if (doc) return doc;
    try {
      return win?.document ?? null;
    } catch {
      return null;
    }
  }
  function normalizeBaseUrl(raw) {
    let value = String(raw ?? "").trim();
    if (!value) return "";
    if (!/^https?:\/\//i.test(value) && /^[\w.-]+\.[a-z]{2,}(?:[/:]|$)/i.test(value)) {
      value = `https://${value}`;
    }
    value = value.replace(/\/+$/g, "");
    value = value.replace(/\/chat\/completions$/i, "");
    value = value.replace(/\/completions$/i, "");
    return value.replace(/\/+$/g, "");
  }
  function normalizeCredential(raw) {
    return String(raw ?? "").trim().replace(/^Bearer\s+/i, "").trim();
  }
  function applyCampusToken(win, rawToken) {
    if (!win) return;
    const [legacyJson, jwt] = parseAuthToken(rawToken);
    let storage = null;
    try {
      storage = win.localStorage;
    } catch {
      storage = null;
    }
    if (storage) {
      try {
        if (legacyJson) {
          const legacy = JSON.parse(legacyJson);
          if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
            storage.setItem("__token", JSON.stringify(legacy));
          }
        } else if (jwt) {
          const legacyRaw = storage.getItem("__token");
          if (legacyRaw) {
            try {
              const legacy = JSON.parse(legacyRaw);
              if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
                legacy.jwt = jwt;
                storage.setItem("__token", JSON.stringify(legacy));
              }
            } catch {
            }
          }
          let portal = {};
          try {
            const portalRaw = storage.getItem("PORTAL_STATE_PERSISTENT");
            const parsed = portalRaw ? JSON.parse(portalRaw) : null;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              portal = parsed;
            }
          } catch {
            portal = {};
          }
          const tokenInfo = portal.tokenInfo && typeof portal.tokenInfo === "object" && !Array.isArray(portal.tokenInfo) ? { ...portal.tokenInfo } : {};
          tokenInfo.jwt = jwt;
          portal.Authorization = jwt;
          portal.tokenInfo = tokenInfo;
          storage.setItem("PORTAL_STATE_PERSISTENT", JSON.stringify(portal));
        }
      } catch {
      }
    }
    if (jwt) {
      try {
        win.document.cookie = `jwt=${jwt}; domain=.unipus.cn; path=/; Secure; SameSite=None`;
      } catch {
      }
    }
  }
  function matchPreset(baseUrl) {
    const normalized = normalizeBaseUrl(baseUrl).toLowerCase();
    if (normalized) {
      const matched = AI_PROVIDER_PRESETS.find(
        (item) => item.id !== "custom" && item.baseUrl.toLowerCase() === normalized
      );
      if (matched) return matched;
      try {
        const host = new URL(normalized).hostname;
        const byHost = AI_PROVIDER_PRESETS.find(
          (item) => item.id !== "custom" && new URL(item.baseUrl).hostname === host
        );
        if (byHost) return byHost;
      } catch {
      }
    }
    return AI_PROVIDER_PRESETS[AI_PROVIDER_PRESETS.length - 1];
  }
  function createEl(doc, tag, className, text) {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text !== void 0) element.textContent = text;
    return element;
  }
  function hasPersistedDoneMarker(win, storageKey) {
    try {
      if (gmGetValue(storageKey, null)) return true;
    } catch {
    }
    try {
      if (win?.localStorage?.getItem(SETUP_DONE_LOCAL_KEY) === "1") return true;
    } catch {
    }
    try {
      const cookie = String(win?.document?.cookie ?? "");
      if (cookie.split(";").some((part) => part.trim().startsWith(`${SETUP_DONE_COOKIE}=`))) {
        return true;
      }
    } catch {
    }
    return false;
  }
  function persistDoneMarker(win, storageKey) {
    try {
      gmSetValue(storageKey, { ...SETUP_DONE_VALUE, doneAt: Date.now() });
    } catch {
    }
    try {
      win?.localStorage?.setItem(SETUP_DONE_LOCAL_KEY, "1");
    } catch {
    }
    try {
      if (win?.document) {
        win.document.cookie = `${SETUP_DONE_COOKIE}=1; domain=.unipus.cn; path=/; max-age=31536000; SameSite=Lax`;
      }
    } catch {
    }
  }
  var SetupWizard = class {
    _runner;
    _win;
    _doc;
    _storageKey;
    _host = null;
    _shadow = null;
    _form = null;
    _providerSelect = null;
    _baseUrlInput = null;
    _keyInput = null;
    _modelInput = null;
    _tokenInput = null;
    _tokenHint = null;
    _autoSubmitInput = null;
    _autoScanInput = null;
    _autoReviewInput = null;
    _speedSelect = null;
    _taskIntervalInput = null;
    _statusBox = null;
    _keyToggle = null;
    _actionButtons = [];
    _open = false;
    _busy = false;
    _menuRegistered = false;
    _finishTimer = null;
    _lastFocus = null;
    _eligible = false;
    constructor(options) {
      this._runner = options.runner;
      this._win = resolveWin(options.win);
      this._doc = resolveDoc(options.doc, this._win);
      this._storageKey = options.storageKey ?? SETUP_STORAGE_KEY;
      if (!this._win || !this._doc) return;
      try {
        if (this._win.top !== this._win.self) return;
      } catch {
        return;
      }
      this._eligible = true;
    }
    get mounted() {
      return Boolean(this._host);
    }
    get opened() {
      return this._open;
    }
    get host() {
      return this._host;
    }
    /** 注册脚本猫菜单入口（幂等）。 */
    registerMenuCommand() {
      if (this._menuRegistered) return;
      this._menuRegistered = true;
      gmRegisterMenuCommand("\u6253\u5F00\u9996\u6B21\u914D\u7F6E\u5411\u5BFC / \u91CD\u65B0\u914D\u7F6E", () => {
        this.open();
      });
    }
    /** 首次使用（无配置且从未完成过向导）时自动弹出。 */
    openIfFirstRun() {
      if (!this._eligible || !this._win || !this._doc) return false;
      if (hasPersistedDoneMarker(this._win, this._storageKey)) return false;
      const config2 = this._runner.snapshot().config;
      if (isAiConfigured(config2)) {
        persistDoneMarker(this._win, this._storageKey);
        return false;
      }
      this.open();
      return true;
    }
    open() {
      if (!this._eligible || !this._win || !this._doc) return;
      this._ensureMounted();
      if (!this._host) return;
      if (this._finishTimer !== null) {
        clearTimeout(this._finishTimer);
        this._finishTimer = null;
      }
      this._lastFocus = this._doc.activeElement ?? null;
      this._populateFromConfig();
      this._setStatus("", "busy");
      this._host.hidden = false;
      this._open = true;
      const focusTarget = this._keyInput?.value ? this._keyInput : this._baseUrlInput;
      try {
        focusTarget?.focus({ preventScroll: true });
        focusTarget?.select?.();
      } catch {
        focusTarget?.focus();
      }
    }
    _ensureMounted() {
      if (this._host) return;
      if (!this._eligible || !this._win || !this._doc) return;
      this._build();
      this._win.addEventListener("keydown", this._onKeyDown);
    }
    close() {
      if (this._busy) return;
      this._closeInternal();
    }
    destroy() {
      if (this._finishTimer !== null) {
        clearTimeout(this._finishTimer);
        this._finishTimer = null;
      }
      this._win?.removeEventListener("keydown", this._onKeyDown);
      this._host?.remove();
      this._host = null;
      this._shadow = null;
      this._form = null;
      this._open = false;
      this._busy = false;
    }
    // ----------------------------------------------------------------------- //
    // DOM
    // ----------------------------------------------------------------------- //
    _build() {
      const doc = this._doc;
      const existing = doc.getElementById(SETUP_HOST_ID);
      if (existing) existing.remove();
      const host = doc.createElement("div");
      host.id = SETUP_HOST_ID;
      host.hidden = true;
      const shadow2 = host.attachShadow({ mode: "open" });
      const style = doc.createElement("style");
      style.textContent = SETUP_WIZARD_STYLES;
      shadow2.appendChild(style);
      const backdrop = createEl(doc, "div", "ucs-backdrop");
      backdrop.dataset.setupBackdrop = "1";
      const dialog = createEl(doc, "section", "ucs-dialog");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      dialog.setAttribute("aria-labelledby", "ucs-title");
      dialog.setAttribute("aria-describedby", "ucs-subtitle");
      dialog.appendChild(this._buildHeader());
      const form = doc.createElement("form");
      form.className = "ucs-form";
      form.noValidate = true;
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void this._save(true);
      });
      form.appendChild(this._buildAiSection());
      form.appendChild(this._buildTokenSection());
      form.appendChild(this._buildOptionsSection());
      form.appendChild(this._buildStatus());
      form.appendChild(this._buildActions());
      dialog.appendChild(form);
      const foot = createEl(
        doc,
        "p",
        "ucs-foot",
        "\u5BC6\u94A5\u53EA\u4FDD\u5B58\u5728\u811A\u672C\u732B\u672C\u5730\u5B58\u50A8\u3002\u4E4B\u540E\u53EF\u5728\u811A\u672C\u732B\u83DC\u5355\u4E2D\u968F\u65F6\u91CD\u65B0\u6253\u5F00\u672C\u5411\u5BFC\u3002"
      );
      dialog.appendChild(foot);
      backdrop.appendChild(dialog);
      shadow2.appendChild(backdrop);
      shadow2.addEventListener("click", this._onClick);
      shadow2.addEventListener("change", this._onChange);
      doc.documentElement.appendChild(host);
      this._host = host;
      this._shadow = shadow2;
      this._form = form;
    }
    _buildHeader() {
      const doc = this._doc;
      const header = createEl(doc, "header", "ucs-head");
      const logo = createEl(doc, "div", "ucs-logo", "");
      logo.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(WIZARD_LOGO_SVG)}")`;
      logo.style.backgroundSize = "100% 100%";
      logo.style.backgroundRepeat = "no-repeat";
      logo.setAttribute("aria-hidden", "true");
      const heading = createEl(doc, "div", "ucs-heading");
      heading.appendChild(createEl(doc, "div", "ucs-eyebrow", "U \u6821\u56ED \xB7 ScriptCat \u667A\u80FD\u52A9\u624B"));
      const title = createEl(doc, "h2", "ucs-title", "\u5148\u82B1 30 \u79D2\uFF0C\u5B8C\u6210\u9996\u6B21\u914D\u7F6E");
      title.id = "ucs-title";
      heading.appendChild(title);
      const subtitle = createEl(
        doc,
        "p",
        "ucs-subtitle",
        "\u63A5\u5165\u4F60\u7684 AI \u63A5\u53E3\u540E\uFF0C\u811A\u672C\u4F1A\u81EA\u52A8\u770B\u89C6\u9891\u3001\u751F\u6210\u7B54\u6848\u5E76\u586B\u5199\u63D0\u4EA4\u3002"
      );
      subtitle.id = "ucs-subtitle";
      heading.appendChild(subtitle);
      const closeBtn = createEl(doc, "button", "ucs-close", "\xD7");
      closeBtn.type = "button";
      closeBtn.dataset.setupAction = "skip";
      closeBtn.setAttribute("aria-label", "\u5173\u95ED\u914D\u7F6E\u5411\u5BFC");
      closeBtn.title = "\u7A0D\u540E\u914D\u7F6E";
      this._actionButtons.push(closeBtn);
      header.appendChild(logo);
      header.appendChild(heading);
      header.appendChild(closeBtn);
      return header;
    }
    _field(labelText, control, hint, forId) {
      const doc = this._doc;
      const wrap = createEl(doc, "div", "ucs-field");
      const label = createEl(doc, "label", "ucs-label", labelText);
      const id = forId ?? control.id;
      if (id) label.htmlFor = id;
      wrap.appendChild(label);
      wrap.appendChild(control);
      if (hint) wrap.appendChild(createEl(doc, "p", "ucs-field-hint", hint));
      return wrap;
    }
    _buildAiSection() {
      const doc = this._doc;
      const section = createEl(doc, "section", "ucs-card");
      section.appendChild(
        this._sectionTitle("1", "\u63A5\u5165 AI \u7B54\u9898\u63A5\u53E3", "OpenAI \u517C\u5BB9\u534F\u8BAE")
      );
      const provider = doc.createElement("select");
      provider.id = "ucs-provider";
      provider.className = "ucs-select";
      for (const preset of AI_PROVIDER_PRESETS) {
        const option = doc.createElement("option");
        option.value = preset.id;
        option.textContent = preset.label;
        provider.appendChild(option);
      }
      this._providerSelect = provider;
      section.appendChild(
        this._field("\u670D\u52A1\u5546", provider, "\u9009\u4E00\u4E2A\u9884\u8BBE\u53EF\u81EA\u52A8\u586B\u597D\u5730\u5740\u4E0E\u6A21\u578B\uFF1B\u4E2D\u8F6C\u7AD9\u8BF7\u9009\u201C\u81EA\u5B9A\u4E49\u201D\u3002")
      );
      const grid = createEl(doc, "div", "ucs-grid");
      const baseUrl = doc.createElement("input");
      baseUrl.id = "ucs-base-url";
      baseUrl.className = "ucs-input";
      baseUrl.type = "text";
      baseUrl.inputMode = "url";
      baseUrl.autocomplete = "off";
      baseUrl.spellcheck = false;
      baseUrl.placeholder = "https://api.deepseek.com/v1";
      this._baseUrlInput = baseUrl;
      grid.appendChild(this._field("API \u5730\u5740\uFF08Base URL\uFF09", baseUrl));
      const model = doc.createElement("input");
      model.id = "ucs-model";
      model.className = "ucs-input";
      model.type = "text";
      model.autocomplete = "off";
      model.spellcheck = false;
      model.placeholder = "\u4F8B\u5982 deepseek-chat / qwen-plus";
      this._modelInput = model;
      grid.appendChild(this._field("\u6A21\u578B\u540D\u79F0", model));
      section.appendChild(grid);
      const keyInput2 = doc.createElement("input");
      keyInput2.id = "ucs-api-key";
      keyInput2.className = "ucs-input ucs-input-inline";
      keyInput2.type = "password";
      keyInput2.autocomplete = "off";
      keyInput2.spellcheck = false;
      keyInput2.placeholder = "\u7C98\u8D34\u4F60\u7684 API Key / Token";
      this._keyInput = keyInput2;
      const keyRow = createEl(doc, "div", "ucs-input-row");
      keyRow.appendChild(keyInput2);
      const toggle = createEl(doc, "button", "ucs-ghost-btn", "\u663E\u793A");
      toggle.type = "button";
      toggle.dataset.setupAction = "toggle-key";
      toggle.setAttribute("aria-label", "\u663E\u793A\u6216\u9690\u85CF AI Token");
      this._keyToggle = toggle;
      keyRow.appendChild(toggle);
      const keyField = createEl(doc, "div", "ucs-field");
      const keyLabel = createEl(doc, "label", "ucs-label", "AI Token\uFF08API Key\uFF09");
      keyLabel.htmlFor = "ucs-api-key";
      keyField.appendChild(keyLabel);
      keyField.appendChild(keyRow);
      keyField.appendChild(
        createEl(doc, "p", "ucs-field-hint", "\u53EA\u4FDD\u5B58\u5728\u672C\u673A\u811A\u672C\u732B\u4E2D\uFF0C\u4E0D\u4F1A\u5199\u8FDB\u65E5\u5FD7\u6216\u53D1\u9001\u7ED9 U\u6821\u56ED\u3002")
      );
      section.appendChild(keyField);
      return section;
    }
    _buildTokenSection() {
      const doc = this._doc;
      const section = createEl(doc, "section", "ucs-card");
      section.appendChild(
        this._sectionTitle("2", "\u7ED1\u5B9A U\u6821\u56ED\u767B\u5F55\u6001", "\u5DF2\u767B\u5F55\u4F1A\u81EA\u52A8\u8BFB\u53D6")
      );
      const tokenInput = doc.createElement("input");
      tokenInput.id = "ucs-campus-token";
      tokenInput.className = "ucs-input ucs-input-inline";
      tokenInput.type = "password";
      tokenInput.autocomplete = "off";
      tokenInput.spellcheck = false;
      tokenInput.placeholder = "\u81EA\u52A8\u8BFB\u53D6\uFF1B\u82E5\u4E3A\u7A7A\uFF0C\u53EF\u7C98\u8D34 U\u6821\u56ED \u7684 JWT Token";
      this._tokenInput = tokenInput;
      const row = createEl(doc, "div", "ucs-input-row");
      row.appendChild(tokenInput);
      const refresh = createEl(doc, "button", "ucs-ghost-btn", "\u8BFB\u53D6\u5F53\u524D");
      refresh.type = "button";
      refresh.dataset.setupAction = "refresh-token";
      row.appendChild(refresh);
      const field = createEl(doc, "div", "ucs-field");
      const label = createEl(doc, "label", "ucs-label", "U\u6821\u56ED Token\uFF08JWT\uFF09");
      label.htmlFor = "ucs-campus-token";
      field.appendChild(label);
      field.appendChild(row);
      this._tokenHint = createEl(doc, "p", "ucs-field-hint", "");
      field.appendChild(this._tokenHint);
      section.appendChild(field);
      return section;
    }
    _buildOptionsSection() {
      const doc = this._doc;
      const section = createEl(doc, "section", "ucs-card ucs-card-options");
      const autoSubmitRow = createEl(doc, "label", "ucs-check-row");
      const autoSubmit = doc.createElement("input");
      autoSubmit.type = "checkbox";
      autoSubmit.id = "ucs-auto-submit";
      autoSubmit.checked = true;
      this._autoSubmitInput = autoSubmit;
      const autoSubmitText = createEl(doc, "span", "ucs-check-text");
      autoSubmitText.appendChild(createEl(doc, "strong", "", "\u7B54\u5B8C\u81EA\u52A8\u63D0\u4EA4"));
      autoSubmitText.appendChild(createEl(doc, "small", "", "AI \u586B\u5199\u7B54\u6848\u540E\u81EA\u52A8\u70B9\u51FB\u63D0\u4EA4\u6309\u94AE"));
      autoSubmitRow.appendChild(autoSubmit);
      autoSubmitRow.appendChild(autoSubmitText);
      section.appendChild(autoSubmitRow);
      const autoScanRow = createEl(doc, "label", "ucs-check-row");
      const autoScan = doc.createElement("input");
      autoScan.type = "checkbox";
      autoScan.id = "ucs-auto-scan";
      autoScan.checked = true;
      this._autoScanInput = autoScan;
      const autoScanText = createEl(doc, "span", "ucs-check-text");
      autoScanText.appendChild(createEl(doc, "strong", "", "\u4FDD\u5B58\u540E\u81EA\u52A8\u626B\u63CF\u5F53\u524D\u8BFE\u7A0B"));
      autoScanText.appendChild(createEl(doc, "small", "", "\u4EC5\u5728\u8BFE\u7A0B\u76EE\u5F55\u9875\u751F\u6548\uFF0C\u626B\u63CF\u5B8C\u6210\u540E\u7531\u4F60\u70B9\u51FB\u5F00\u59CB"));
      autoScanRow.appendChild(autoScan);
      autoScanRow.appendChild(autoScanText);
      section.appendChild(autoScanRow);
      const autoReviewRow = createEl(doc, "label", "ucs-check-row");
      const autoReview = doc.createElement("input");
      autoReview.type = "checkbox";
      autoReview.id = "ucs-auto-review";
      autoReview.checked = true;
      this._autoReviewInput = autoReview;
      const autoReviewText = createEl(doc, "span", "ucs-check-text");
      autoReviewText.appendChild(createEl(doc, "strong", "", "AI \u81EA\u52A8\u590D\u6838"));
      autoReviewText.appendChild(
        createEl(doc, "small", "", "\u7B2C\u4E00\u8F6E\u56DE\u7B54\u540E\u518D\u72EC\u7ACB\u68C0\u67E5\u4E00\u904D\uFF0C\u66F4\u51C6\u4F46\u8017\u65F6\u4E0E\u8D39\u7528\u7EA6\u7FFB\u500D")
      );
      autoReviewRow.appendChild(autoReview);
      autoReviewRow.appendChild(autoReviewText);
      section.appendChild(autoReviewRow);
      const speedWrap = createEl(doc, "div", "ucs-speed-row");
      const speedLabel = createEl(doc, "label", "ucs-label", "\u89C6\u9891\u9ED8\u8BA4\u500D\u901F");
      const speed = doc.createElement("select");
      speed.id = "ucs-speed";
      speed.className = "ucs-select ucs-select-small";
      for (const item of SPEED_OPTIONS) {
        const option = doc.createElement("option");
        option.value = item;
        option.textContent = `${item}x`;
        speed.appendChild(option);
      }
      speed.value = "2";
      this._speedSelect = speed;
      speedLabel.htmlFor = "ucs-speed";
      speedWrap.appendChild(speedLabel);
      speedWrap.appendChild(speed);
      section.appendChild(speedWrap);
      const intervalWrap = createEl(doc, "div", "ucs-speed-row");
      const intervalLabel = createEl(doc, "label", "ucs-label", "\u4EFB\u52A1\u95F4\u9694\u7B49\u5F85\uFF08\u79D2\uFF09");
      const interval = doc.createElement("input");
      interval.id = "ucs-task-interval";
      interval.className = "ucs-input ucs-interval-input";
      interval.type = "number";
      interval.min = "0";
      interval.max = "600";
      interval.step = "5";
      interval.inputMode = "numeric";
      interval.value = "30";
      this._taskIntervalInput = interval;
      intervalLabel.htmlFor = "ucs-task-interval";
      intervalWrap.appendChild(intervalLabel);
      intervalWrap.appendChild(interval);
      section.appendChild(intervalWrap);
      section.appendChild(
        createEl(
          doc,
          "p",
          "ucs-field-hint ucs-interval-hint",
          "\u6BCF\u9879\u4EFB\u52A1 / \u91CD\u505A\u524D\u968F\u673A\u7B49\u5F85\u7EA6 0.8\u20131.3 \u500D\uFF0C\u9ED8\u8BA4 30 \u79D2\uFF1B\u5EFA\u8BAE 25\u201360 \u79D2\uFF0C0 \u8868\u793A\u5173\u95ED\u3002"
        )
      );
      return section;
    }
    _buildStatus() {
      const doc = this._doc;
      const box = createEl(doc, "div", "ucs-status");
      box.setAttribute("role", "status");
      box.setAttribute("aria-live", "polite");
      box.hidden = true;
      this._statusBox = box;
      return box;
    }
    _buildActions() {
      const doc = this._doc;
      const actions = createEl(doc, "div", "ucs-actions");
      const skip = createEl(doc, "button", "ucs-text-btn", "\u7A0D\u540E\u518D\u8BF4");
      skip.type = "button";
      skip.dataset.setupAction = "skip";
      skip.title = "\u6682\u4E0D\u914D\u7F6E\uFF1B\u4E0B\u6B21\u6253\u5F00\u9875\u9762\u4ECD\u4F1A\u63D0\u9192";
      this._actionButtons.push(skip);
      const spacer = createEl(doc, "span", "ucs-spacer");
      const saveOnly = createEl(doc, "button", "ucs-secondary-btn", "\u4EC5\u4FDD\u5B58");
      saveOnly.type = "button";
      saveOnly.dataset.setupAction = "save";
      this._actionButtons.push(saveOnly);
      const testSave = createEl(doc, "button", "ucs-primary-btn", "\u6D4B\u8BD5\u5E76\u8FDB\u5165");
      testSave.type = "submit";
      testSave.dataset.setupAction = "test-save";
      this._actionButtons.push(testSave);
      actions.appendChild(skip);
      actions.appendChild(spacer);
      actions.appendChild(saveOnly);
      actions.appendChild(testSave);
      return actions;
    }
    _sectionTitle(step, title, tag) {
      const doc = this._doc;
      const row = createEl(doc, "div", "ucs-section-title");
      const num = createEl(doc, "span", "ucs-step", step);
      num.setAttribute("aria-hidden", "true");
      row.appendChild(num);
      row.appendChild(createEl(doc, "span", "ucs-section-name", title));
      row.appendChild(createEl(doc, "span", "ucs-tag", tag));
      return row;
    }
    // ----------------------------------------------------------------------- //
    // 状态同步
    // ----------------------------------------------------------------------- //
    _populateFromConfig() {
      const config2 = this._runner.snapshot().config;
      const preset = config2.base_url?.trim() ? matchPreset(config2.base_url) : AI_PROVIDER_PRESETS[0];
      if (this._providerSelect) this._providerSelect.value = preset.id;
      if (this._baseUrlInput) this._baseUrlInput.value = config2.base_url || preset.baseUrl;
      if (this._modelInput) this._modelInput.value = config2.model || preset.model;
      if (this._keyInput) {
        this._keyInput.value = config2.api_key || "";
        this._keyInput.type = "password";
      }
      if (this._keyToggle) {
        this._keyToggle.textContent = "\u663E\u793A";
        this._keyToggle.setAttribute("aria-label", "\u663E\u793A AI Token");
      }
      const live = readLiveToken(this._win);
      const [, savedJwt] = parseAuthToken(config2.token_full);
      if (this._tokenInput) this._tokenInput.value = live || savedJwt || "";
      this._updateTokenHint(live ? "live" : savedJwt ? "saved" : "missing");
      if (this._autoSubmitInput) this._autoSubmitInput.checked = config2.auto_submit !== false;
      if (this._autoScanInput) this._autoScanInput.checked = true;
      if (this._autoReviewInput) this._autoReviewInput.checked = config2.answer_review_pass !== false;
      if (this._speedSelect) {
        const raw = String(config2.video_playback_rate ?? 2);
        this._speedSelect.value = SPEED_OPTIONS.includes(raw) ? raw : "2";
      }
      if (this._taskIntervalInput) {
        const raw = Number(config2.task_interval_seconds ?? 30);
        const safe = Number.isFinite(raw) ? Math.min(600, Math.max(0, raw)) : 30;
        this._taskIntervalInput.value = String(Math.round(safe));
      }
    }
    _updateTokenHint(kind) {
      if (!this._tokenHint) return;
      this._tokenHint.classList.remove("is-ok", "is-warn");
      switch (kind) {
        case "live":
          this._tokenHint.textContent = "\u5DF2\u4ECE\u5F53\u524D U\u6821\u56ED \u767B\u5F55\u6001\u81EA\u52A8\u8BFB\u53D6\uFF0C\u65E0\u9700\u624B\u52A8\u586B\u5199\u3002";
          this._tokenHint.classList.add("is-ok");
          break;
        case "saved":
          this._tokenHint.textContent = "\u5DF2\u8F7D\u5165\u4E0A\u6B21\u4FDD\u5B58\u7684 U\u6821\u56ED Token\u3002";
          this._tokenHint.classList.add("is-ok");
          break;
        case "copied":
          this._tokenHint.textContent = "\u5DF2\u91CD\u65B0\u8BFB\u53D6\u5F53\u524D\u767B\u5F55\u6001 Token\u3002";
          this._tokenHint.classList.add("is-ok");
          break;
        case "manual":
          this._tokenHint.textContent = "\u5C06\u4F7F\u7528\u4F60\u624B\u52A8\u7C98\u8D34\u7684 Token\uFF08JWT \u901A\u5E38\u4EE5 eyJ \u5F00\u5934\uFF09\u3002";
          break;
        default:
          this._tokenHint.textContent = "\u672A\u68C0\u6D4B\u5230\u767B\u5F55 Token\uFF1A\u8BF7\u5148\u767B\u5F55 U\u6821\u56ED \u540E\u70B9\u201C\u8BFB\u53D6\u5F53\u524D\u201D\uFF0C\u6216\u624B\u52A8\u7C98\u8D34 Token\u3002";
          this._tokenHint.classList.add("is-warn");
          break;
      }
    }
    _setStatus(message, kind) {
      const box = this._statusBox;
      if (!box) return;
      box.classList.remove("is-ok", "is-error", "is-busy");
      if (!message) {
        box.hidden = true;
        box.textContent = "";
        return;
      }
      box.hidden = false;
      box.textContent = message;
      box.classList.add(`is-${kind}`);
    }
    _setBusy(busy) {
      this._busy = busy;
      for (const button of this._actionButtons) button.disabled = busy;
      if (this._host) this._host.dataset.busy = busy ? "1" : "0";
      if (this._keyToggle) this._keyToggle.disabled = busy;
      for (const control of [
        this._providerSelect,
        this._baseUrlInput,
        this._modelInput,
        this._keyInput,
        this._tokenInput,
        this._autoSubmitInput,
        this._autoScanInput,
        this._autoReviewInput,
        this._speedSelect,
        this._taskIntervalInput
      ]) {
        if (control) control.disabled = busy;
      }
    }
    _closeInternal() {
      if (!this._host) return;
      this._host.hidden = true;
      this._open = false;
      this._setBusy(false);
      if (this._lastFocus && this._lastFocus.isConnected) {
        try {
          this._lastFocus.focus({ preventScroll: true });
        } catch {
        }
      }
      this._lastFocus = null;
    }
    _finishAfterSave() {
      const shouldScan = Boolean(this._autoScanInput?.checked);
      this._closeInternal();
      const snapshot = this._runner.snapshot();
      if (shouldScan && snapshot.pageKind === "ucloud_directory" && typeof this._runner.scan === "function") {
        void this._runner.scan(false);
      }
    }
    // ----------------------------------------------------------------------- //
    // 交互
    // ----------------------------------------------------------------------- //
    _onKeyDown = (event) => {
      if (!this._open) return;
      if (event.key === "Escape") {
        if (!this._busy) {
          event.preventDefault();
          this._closeInternal();
        }
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = this._focusableElements();
      if (!focusables.length) return;
      const active = this._shadow?.activeElement;
      const index = active ? focusables.indexOf(active) : -1;
      if (event.shiftKey && index <= 0) {
        event.preventDefault();
        focusables[focusables.length - 1]?.focus();
      } else if (!event.shiftKey && index === focusables.length - 1) {
        event.preventDefault();
        focusables[0]?.focus();
      }
    };
    _focusableElements() {
      if (!this._shadow) return [];
      return [...this._shadow.querySelectorAll("button, input, select, [tabindex]")].filter(
        (element) => !element.hasAttribute("disabled") && !element.hidden
      );
    }
    _onChange = (event) => {
      const target = event.target;
      if (!target) return;
      if (target === this._providerSelect) {
        const preset = AI_PROVIDER_PRESETS.find((item) => item.id === this._providerSelect?.value);
        if (!preset || preset.id === "custom") return;
        if (this._baseUrlInput) this._baseUrlInput.value = preset.baseUrl;
        if (this._modelInput) this._modelInput.value = preset.model;
        this._setStatus("", "busy");
      } else if (target === this._tokenInput) {
        this._updateTokenHint(target.value.trim() ? "manual" : "missing");
      }
    };
    _onClick = (event) => {
      const target = event.target;
      if (!target) return;
      if (target.dataset && target.dataset.setupBackdrop === "1") {
        if (!this._busy) this._closeInternal();
        return;
      }
      const actionEl = target.closest("[data-setup-action]");
      if (!actionEl || actionEl.hasAttribute("disabled")) return;
      const action = actionEl.dataset.setupAction;
      switch (action) {
        case "skip":
          if (!this._busy) this._closeInternal();
          break;
        case "save":
          void this._save(false);
          break;
        case "test-save":
          void this._save(true);
          break;
        case "toggle-key": {
          if (!this._keyInput || !this._keyToggle) break;
          const showing = this._keyInput.type === "text";
          this._keyInput.type = showing ? "password" : "text";
          this._keyToggle.textContent = showing ? "\u663E\u793A" : "\u9690\u85CF";
          this._keyToggle.setAttribute("aria-label", showing ? "\u663E\u793A AI Token" : "\u9690\u85CF AI Token");
          break;
        }
        case "refresh-token": {
          if (!this._tokenInput) break;
          const live = readLiveToken(this._win);
          if (live) {
            this._tokenInput.value = live;
            this._updateTokenHint("copied");
          } else {
            this._tokenInput.value = "";
            this._updateTokenHint("missing");
          }
          break;
        }
        default:
          break;
      }
    };
    _validate() {
      const baseUrl = normalizeBaseUrl(this._baseUrlInput?.value ?? "");
      const apiKey = normalizeCredential(this._keyInput?.value ?? "");
      const model = String(this._modelInput?.value ?? "").trim();
      const tokenInput = normalizeCredential(this._tokenInput?.value ?? "");
      const token = tokenInput || normalizeCredential(readLiveToken(this._win) || "");
      if (!baseUrl) {
        this._baseUrlInput?.focus();
        return "\u8BF7\u586B\u5199 AI \u63A5\u53E3\u5730\u5740\uFF08\u4F8B\u5982 https://api.deepseek.com/v1\uFF09";
      }
      if (!/^https?:\/\//i.test(baseUrl)) {
        this._baseUrlInput?.focus();
        return "API \u5730\u5740\u5FC5\u987B\u4EE5 http:// \u6216 https:// \u5F00\u5934";
      }
      try {
        void new URL(baseUrl);
      } catch {
        this._baseUrlInput?.focus();
        return "API \u5730\u5740\u683C\u5F0F\u4E0D\u6B63\u786E\uFF0C\u8BF7\u68C0\u67E5\u662F\u5426\u6709\u591A\u4F59\u5B57\u7B26";
      }
      if (!apiKey) {
        this._keyInput?.focus();
        return "\u8BF7\u586B\u5199 AI Token\uFF08API Key\uFF09";
      }
      if (!model) {
        this._modelInput?.focus();
        return "\u8BF7\u586B\u5199\u6A21\u578B\u540D\u79F0\uFF08\u53EF\u70B9\u670D\u52A1\u5546\u9884\u8BBE\u81EA\u52A8\u586B\u5165\uFF09";
      }
      if (apiKey.length < 8) {
        this._keyInput?.focus();
        return "AI Token \u770B\u8D77\u6765\u592A\u77ED\u4E86\uFF0C\u8BF7\u68C0\u67E5\u662F\u5426\u5B8C\u6574\u7C98\u8D34";
      }
      return { baseUrl, apiKey, model, token };
    }
    async _save(withTest) {
      if (this._busy) return;
      const values = this._validate();
      if (typeof values === "string") {
        this._setStatus(values, "error");
        return;
      }
      const speedRaw = Number(this._speedSelect?.value ?? 2);
      const speed = SPEED_OPTIONS.includes(String(speedRaw)) ? speedRaw : 2;
      const intervalText = String(this._taskIntervalInput?.value ?? "").trim();
      const intervalRaw = intervalText === "" ? 30 : Number(intervalText);
      if (!Number.isFinite(intervalRaw) || intervalRaw < 0 || intervalRaw > 600) {
        this._taskIntervalInput?.focus();
        this._setStatus("\u4EFB\u52A1\u95F4\u9694\u7B49\u5F85\u9700\u586B\u5199 0\u2013600 \u4E4B\u95F4\u7684\u79D2\u6570\uFF08\u5EFA\u8BAE 30 \u79D2\uFF09", "error");
        return;
      }
      const taskIntervalSeconds = Math.round(intervalRaw);
      const partial = {
        base_url: values.baseUrl,
        api_key: values.apiKey,
        model: values.model,
        auto_submit: this._autoSubmitInput?.checked !== false,
        answer_review_pass: this._autoReviewInput?.checked !== false,
        video_playback_rate: speed,
        task_interval_seconds: taskIntervalSeconds,
        // 用户明确要求由接入的 AI 答题，默认关闭上游的“官方答案接口优先”
        answer_api_enabled: false
      };
      if (values.token) partial.token_full = values.token;
      if (values.token) {
        try {
          syncAuthState(this._win, values.token);
          applyCampusToken(this._win, values.token);
        } catch {
        }
      }
      this._setBusy(true);
      this._setStatus("\u6B63\u5728\u4FDD\u5B58\u914D\u7F6E\u2026", "busy");
      const result = this._runner.updateConfig(partial);
      if (!result.ok) {
        this._setBusy(false);
        this._setStatus(result.error ?? "\u914D\u7F6E\u4FDD\u5B58\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", "error");
        return;
      }
      persistDoneMarker(this._win, this._storageKey);
      if (!withTest) {
        this._setBusy(false);
        this._finishAfterSave();
        return;
      }
      this._setStatus("\u914D\u7F6E\u5DF2\u4FDD\u5B58\uFF0C\u6B63\u5728\u6D4B\u8BD5 AI \u63A5\u53E3\u8FDE\u901A\u6027\u2026", "busy");
      try {
        const test = await this._runner.testApiConnection();
        if (test.apiOk) {
          this._setStatus("\u8FDE\u63A5\u6210\u529F\uFF01\u5DF2\u914D\u7F6E\u5B8C\u6210\uFF0C\u6B63\u5728\u8FDB\u5165\u5DE5\u4F5C\u53F0\u2026", "ok");
          this._finishTimer = setTimeout(() => {
            this._finishTimer = null;
            if (!this._host) return;
            this._setBusy(false);
            this._finishAfterSave();
          }, 650);
        } else {
          this._setBusy(false);
          const detail = test.error || test.apiStatus || "AI \u63A5\u53E3\u6CA1\u6709\u8FD4\u56DE\u53EF\u7528\u7ED3\u679C";
          this._setStatus(
            `\u914D\u7F6E\u5DF2\u4FDD\u5B58\uFF0C\u4F46\u63A5\u53E3\u68C0\u6D4B\u672A\u901A\u8FC7\uFF1A${detail}\u3002\u8BF7\u68C0\u67E5\u5730\u5740\u3001Token\u3001\u6A21\u578B\u540D\uFF0C\u6216\u70B9\u51FB\u201C\u4EC5\u4FDD\u5B58\u201D\u7A0D\u540E\u518D\u8C03\u3002`,
            "error"
          );
        }
      } catch (error) {
        this._setBusy(false);
        const message = error instanceof Error ? error.message : String(error);
        this._setStatus(`\u914D\u7F6E\u5DF2\u4FDD\u5B58\uFF0C\u4F46\u63A5\u53E3\u68C0\u6D4B\u5F02\u5E38\uFF1A${message}`, "error");
      }
    }
  };
  var SETUP_WIZARD_STYLES = String.raw`
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  color-scheme: light;
  font-family: -apple-system, BlinkMacSystemFont, "HarmonyOS Sans SC", "HarmonyOS Sans",
    "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC",
    sans-serif;
  font-size: 13px;
  line-height: 1.45;
  color: #1d1d1f;
  text-align: left;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* :host 上的 all: initial 可能盖过浏览器默认的 [hidden] 规则，这里显式兜底。 */
:host([hidden]) { display: none !important; }

*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button, input, select { font: inherit; color: inherit; }

.ucs-backdrop {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(14, 23, 42, 0.46);
  -webkit-backdrop-filter: blur(10px) saturate(1.15);
  backdrop-filter: blur(10px) saturate(1.15);
  overflow: auto;
  animation: ucs-fade 180ms ease both;
}

.ucs-dialog {
  width: min(568px, 100%);
  max-height: calc(100vh - 40px);
  overflow-y: auto;
  padding: 24px 26px 18px;
  border-radius: 24px;
  background: #ffffff;
  box-shadow:
    0 32px 80px -20px rgba(10, 20, 45, 0.45),
    0 10px 30px -12px rgba(10, 20, 45, 0.22),
    0 0 0 1px rgba(255, 255, 255, 0.6) inset;
  animation: ucs-pop 240ms cubic-bezier(.2, .85, .25, 1.08) both;
}

.ucs-dialog::-webkit-scrollbar { width: 8px; }
.ucs-dialog::-webkit-scrollbar-thumb { background: #d7dde7; border-radius: 999px; }

@keyframes ucs-fade { from { opacity: 0; } }
@keyframes ucs-pop {
  from { opacity: 0; transform: translateY(12px) scale(.975); }
  60% { transform: translateY(-1px) scale(1.003); }
}

.ucs-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 16px; }

.ucs-logo {
  flex: none;
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border-radius: 13px;
  background: linear-gradient(145deg, #2f7df6 0%, #2456d8 55%, #6d4be0 100%);
  color: #fff;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.5px;
  box-shadow: 0 8px 20px -6px rgba(36, 86, 216, 0.55), 0 1px 0 rgba(255,255,255,.35) inset;
}

.ucs-heading { flex: 1; min-width: 0; }
.ucs-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .08em; color: #3867d6; text-transform: uppercase; margin-bottom: 2px; }
.ucs-title { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 750; letter-spacing: -0.01em; color: #121722; }
.ucs-subtitle { margin: 5px 0 0; font-size: 12.5px; color: #5d6676; }

.ucs-close {
  flex: none;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 999px;
  background: #f1f4f9;
  color: #606a7a;
  font-size: 19px;
  line-height: 1;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease, transform 140ms ease;
}
.ucs-close:hover { background: #e7ecf4; color: #1d2433; }
.ucs-close:active { transform: scale(.94); }

.ucs-form { display: flex; flex-direction: column; gap: 12px; }

.ucs-card {
  padding: 13px 15px 14px;
  border: 1px solid #e6ebf3;
  border-radius: 16px;
  background: linear-gradient(180deg, #fafbfe 0%, #f6f8fc 100%);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ucs-section-title { display: flex; align-items: center; gap: 8px; }
.ucs-step {
  flex: none;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  background: #2463eb;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  box-shadow: 0 3px 8px -2px rgba(36, 99, 235, 0.55);
}
.ucs-section-name { font-size: 13.5px; font-weight: 700; color: #1b2332; }
.ucs-tag {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 999px;
  background: #eaf1ff;
  color: #2f5fce;
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}

.ucs-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ucs-label { font-size: 11.5px; font-weight: 650; color: #3d4758; letter-spacing: .01em; }
.ucs-field-hint { margin: 0; font-size: 10.5px; line-height: 1.4; color: #778092; }
.ucs-field-hint.is-ok { color: #18794a; }
.ucs-field-hint.is-warn { color: #a15c07; }

.ucs-grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 10px; }

.ucs-input, .ucs-select {
  width: 100%;
  height: 38px;
  padding: 0 11px;
  border: 1px solid #d5dce8;
  border-radius: 11px;
  background: #ffffff;
  color: #141a25;
  font-size: 12.5px;
  outline: none;
  transition: border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
}
.ucs-input::placeholder { color: #a1a9b7; }
.ucs-input:hover, .ucs-select:hover { border-color: #b8c4d7; }
.ucs-input:focus, .ucs-select:focus {
  border-color: #2d6cf0;
  box-shadow: 0 0 0 3px rgba(45, 108, 240, 0.15);
  background: #fff;
}
.ucs-input:disabled, .ucs-select:disabled { opacity: .6; cursor: not-allowed; }
.ucs-select {
  appearance: none;
  -webkit-appearance: none;
  padding-right: 30px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.2 6 7.7l3.5-3.5' fill='none' stroke='%23626b7c' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
  cursor: pointer;
}
.ucs-select-small { width: auto; min-width: 84px; height: 32px; padding: 0 30px 0 10px; border-radius: 9px; font-size: 12px; }

.ucs-input-row { display: flex; align-items: center; gap: 7px; }
.ucs-input-inline { flex: 1; min-width: 0; }
.ucs-ghost-btn {
  flex: none;
  height: 38px;
  padding: 0 12px;
  border: 1px solid #d5dce8;
  border-radius: 11px;
  background: #fff;
  color: #33415a;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, transform 120ms ease;
}
.ucs-ghost-btn:hover { background: #f2f6ff; border-color: #b9c9e8; color: #1f4dbb; }
.ucs-ghost-btn:active { transform: translateY(1px); }
.ucs-ghost-btn:disabled { opacity: .55; cursor: not-allowed; }

.ucs-card-options { gap: 0; padding: 7px 15px 10px; }
.ucs-check-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 0;
  cursor: pointer;
}
.ucs-check-row input[type="checkbox"] {
  flex: none;
  width: 16px;
  height: 16px;
  margin: 2px 0 0;
  accent-color: #2463eb;
  cursor: pointer;
}
.ucs-check-text { display: flex; flex-direction: column; gap: 1px; }
.ucs-check-text strong { font-size: 12.5px; font-weight: 650; color: #202a3b; }
.ucs-check-text small { font-size: 10.5px; color: #7a8495; }

.ucs-speed-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 9px;
  margin-top: 2px;
  border-top: 1px solid #e7ebf3;
}
.ucs-interval-input {
  width: 88px;
  height: 32px;
  padding: 0 8px;
  border-radius: 9px;
  text-align: center;
  font-size: 12px;
}
.ucs-interval-hint { margin: -4px 2px 2px; }

.ucs-status {
  padding: 9px 12px;
  border-radius: 11px;
  border: 1px solid transparent;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-word;
}
.ucs-status.is-busy { background: #eff5ff; border-color: #cfe0ff; color: #1f50b8; }
.ucs-status.is-ok { background: #ecfbf3; border-color: #bdebd2; color: #126b40; }
.ucs-status.is-error { background: #fff2f1; border-color: #ffd0cc; color: #a5241c; }

.ucs-actions { display: flex; align-items: center; gap: 8px; padding-top: 2px; }
.ucs-spacer { flex: 1; }

.ucs-text-btn {
  border: 0;
  background: transparent;
  color: #6a7383;
  font-size: 12px;
  padding: 7px 4px;
  cursor: pointer;
  border-radius: 8px;
}
.ucs-text-btn:hover { color: #26344d; background: #f3f6fb; }

.ucs-secondary-btn, .ucs-primary-btn {
  height: 38px;
  padding: 0 16px;
  border-radius: 11px;
  font-size: 12.5px;
  font-weight: 650;
  cursor: pointer;
  transition: transform 120ms ease, box-shadow 160ms ease, filter 140ms ease, background 140ms ease;
  white-space: nowrap;
}
.ucs-secondary-btn {
  border: 1px solid #d2dbea;
  background: #fff;
  color: #30415e;
}
.ucs-secondary-btn:hover { background: #f4f7fd; border-color: #b7c7e2; }
.ucs-primary-btn {
  border: 1px solid #1d4fd0;
  background: linear-gradient(180deg, #3b7df7 0%, #2563eb 100%);
  color: #fff;
  box-shadow: 0 8px 18px -8px rgba(37, 99, 235, 0.7), 0 1px 0 rgba(255,255,255,.28) inset;
}
.ucs-primary-btn:hover { filter: brightness(1.05); }
.ucs-primary-btn:active, .ucs-secondary-btn:active { transform: translateY(1px); }
.ucs-primary-btn:disabled, .ucs-secondary-btn:disabled, .ucs-text-btn:disabled {
  opacity: .55;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}

.ucs-foot { margin: 12px 2px 0; font-size: 10.5px; line-height: 1.5; color: #8a92a1; text-align: center; }

@media (max-width: 560px) {
  .ucs-backdrop { padding: 10px; align-items: flex-start; }
  .ucs-dialog { padding: 18px 16px 14px; border-radius: 20px; margin: auto 0; }
  .ucs-grid { grid-template-columns: 1fr; }
  .ucs-title { font-size: 18px; }
  .ucs-actions { flex-wrap: wrap; }
  .ucs-spacer { display: none; }
  .ucs-text-btn { order: 3; width: 100%; text-align: center; }
  .ucs-primary-btn { flex: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .ucs-backdrop, .ucs-dialog { animation: none; }
  * { transition: none !important; }
}
`;

  // preview/preview.ts
  var config = { ...DEFAULT_CONFIG };
  window.localStorage.setItem(
    "__token",
    JSON.stringify({
      rt: "demo-refresh-token",
      jwt: "eyJhbGciOiJIUzI1NiJ9.eyJvcGVuSWQiOiJhYmNkZWYxMjM0NTY3ODkwMTIzNDU2Nzg5MDEyMzQ1Njc4In0.demo",
      rtExpire: 0,
      jwtExpire: 0
    })
  );
  var wizard = new SetupWizard({
    win: window,
    doc: document,
    runner: {
      snapshot: () => ({ config, pageKind: "ucloud_directory" }),
      updateConfig: (partial) => {
        Object.assign(config, partial);
        return { ok: true };
      },
      async testApiConnection() {
        return { ok: true, apiOk: true, apiFail: false, apiStatus: "\u8FDE\u63A5\u6210\u529F" };
      },
      async scan() {
        return void 0;
      }
    }
  });
  wizard.open();
  var shadow = document.getElementById("unipus-setup-host")?.shadowRoot;
  var keyInput = shadow?.getElementById("ucs-api-key");
  if (keyInput) {
    keyInput.value = "sk-demo-7f3a1c9e4b2d8a6f5e0c3d7b1a9e2f4c";
    shadow?.activeElement?.blur?.();
  }
})();
