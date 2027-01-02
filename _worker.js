// node_modules/hono/dist/http-exception.js
var HTTPException = class extends Error {
  res;
  status;
  /**
  * Creates an instance of `HTTPException`.
  * @param status - HTTP status code for the exception. Defaults to 500.
  * @param options - Additional options for the exception.
  */
  constructor(status = 500, options) {
    super(options?.message, { cause: options?.cause });
    this.res = options?.res;
    this.status = status;
  }
  /**
  * Returns the response object associated with the exception.
  * If a response object is not provided, a new response is created with the error message and status code.
  * @returns The response object.
  */
  getResponse() {
    if (this.res) return new Response(this.res.body, {
      status: this.status,
      headers: this.res.headers
    });
    return new Response(this.message, { status: this.status });
  }
};

// node_modules/hono/dist/request/constants.js
var GET_MATCH_RESULT = Symbol();

// node_modules/hono/dist/utils/buffer.js
var bufferToFormData = (arrayBuffer, contentType) => {
  return new Response(arrayBuffer, { headers: { "Content-Type": contentType.replace(/^[^;]+/, (mediaType) => mediaType.toLowerCase()) } }).formData();
};

// node_modules/hono/dist/utils/body.js
var MAX_NESTED_OBJECTS = 1e4;
var isRawRequest = (request) => "headers" in request;
var parseBody = async (request, options = /* @__PURE__ */ Object.create(null)) => {
  const { all = false, dot = false } = options;
  const mediaType = (isRawRequest(request) ? request.headers : request.raw.headers).get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (mediaType === "multipart/form-data" || mediaType === "application/x-www-form-urlencoded") return parseFormData(request, {
    all,
    dot
  });
  return {};
};
async function parseFormData(request, options) {
  if (!isRawRequest(request) && request.bodyCache.formData) return convertFormDataToBodyData(await request.bodyCache.formData, options);
  const headers = isRawRequest(request) ? request.headers : request.raw.headers;
  const arrayBuffer = await request.arrayBuffer();
  const formDataPromise = bufferToFormData(arrayBuffer, headers.get("Content-Type") || "");
  if (!isRawRequest(request)) request.bodyCache.formData = formDataPromise;
  const formData = await formDataPromise;
  if (formData) return convertFormDataToBodyData(formData, options);
  return {};
}
function convertFormDataToBodyData(formData, options) {
  const form = /* @__PURE__ */ Object.create(null);
  const nestingState = { count: 0 };
  formData.forEach((value, key) => {
    if (!(options.all || key.endsWith("[]"))) form[key] = value;
    else handleParsingAllValues(form, key, value);
  });
  if (options.dot) Object.entries(form).forEach(([key, value]) => {
    if (key.includes(".")) {
      handleParsingNestedValues(form, key, value, nestingState);
      delete form[key];
    }
  });
  return form;
}
var handleParsingAllValues = (form, key, value) => {
  if (form[key] !== void 0) {
    if (Array.isArray(form[key])) form[key].push(value);
    else form[key] = [form[key], value];
  } else if (!key.endsWith("[]")) form[key] = value;
  else form[key] = [value];
};
var handleParsingNestedValues = (form, key, value, state) => {
  if (/(?:^|\.)(?:__proto__|constructor\.prototype)\./.test(key)) return;
  let nestedForm = form;
  const keys = key.split(".", 34);
  if (keys.length > 33) throwNestingLimitExceeded();
  keys.forEach((key2, index) => {
    if (index === keys.length - 1) nestedForm[key2] = value;
    else {
      if (!nestedForm[key2] || typeof nestedForm[key2] !== "object" || Array.isArray(nestedForm[key2]) || nestedForm[key2] instanceof File) {
        if (state.count++ >= MAX_NESTED_OBJECTS) throwNestingLimitExceeded();
        nestedForm[key2] = /* @__PURE__ */ Object.create(null);
      }
      nestedForm = nestedForm[key2];
    }
  });
};
var throwNestingLimitExceeded = () => {
  throw new Error("Nesting limit exceeded");
};

// node_modules/hono/dist/utils/url.js
var splitPath = (path) => {
  const paths = path.split("/");
  if (paths[0] === "") paths.shift();
  return paths;
};
var splitRoutingPath = (routePath2) => {
  const { groups, path } = extractGroupsFromPath(routePath2);
  const paths = splitPath(path);
  return replaceGroupMarks(paths, groups);
};
var extractGroupsFromPath = (path) => {
  const groups = [];
  path = path.replace(/\{[^}]+\}/g, (match2, index) => {
    const mark = `@${index}`;
    groups.push([mark, match2]);
    return mark;
  });
  return {
    groups,
    path
  };
};
var replaceGroupMarks = (paths, groups) => {
  for (let i = groups.length - 1; i >= 0; i--) {
    const [mark] = groups[i];
    for (let j = paths.length - 1; j >= 0; j--) if (paths[j].includes(mark)) {
      paths[j] = paths[j].replace(mark, groups[i][1]);
      break;
    }
  }
  return paths;
};
var patternCache = {};
var getPattern = (label, next) => {
  if (label === "*") return "*";
  const match2 = label.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
  if (match2) {
    const cacheKey = `${label}#${next}`;
    if (!patternCache[cacheKey]) {
      if (match2[2]) patternCache[cacheKey] = next === "" ? [
        cacheKey,
        match2[1],
        new RegExp(`^(?:${match2[2]})(?=/$)`)
      ] : next && next[0] !== ":" && next[0] !== "*" ? [
        cacheKey,
        match2[1],
        new RegExp(`^(?:${match2[2]})(?=/${next})`)
      ] : [
        label,
        match2[1],
        new RegExp(`^(?:${match2[2]})$`)
      ];
      else patternCache[cacheKey] = [
        label,
        match2[1],
        true
      ];
    }
    return patternCache[cacheKey];
  }
  return null;
};
var tryDecode = (str, decoder2) => {
  try {
    return decoder2(str);
  } catch {
    return str.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match2) => {
      try {
        return decoder2(match2);
      } catch {
        return match2;
      }
    });
  }
};
var decodeURIWithPreservedPercent = (value) => decodeURI(value.includes("%25") ? value.replace(/%25/g, "%2525") : value);
var getPath = (request) => {
  const url = request.url;
  const start = url.charCodeAt(0) === 47 ? 0 : url.indexOf("/", url.indexOf(":") + 4);
  let i = start;
  for (; i < url.length; i++) {
    const charCode = url.charCodeAt(i);
    if (charCode === 37) {
      const queryIndex = url.indexOf("?", i);
      const hashIndex = url.indexOf("#", i);
      const end = queryIndex === -1 ? hashIndex === -1 ? void 0 : hashIndex : hashIndex === -1 ? queryIndex : Math.min(queryIndex, hashIndex);
      const path = url.slice(start, end);
      const decoded = tryDecode(path, decodeURIWithPreservedPercent);
      if (/%(?![0-9A-Fa-f]{2})/.test(path)) {
        const rewritten = new URL("http://localhost");
        rewritten.pathname = decoded.replace(/[\\\t\n\r]/g, encodeURIComponent);
        if (tryDecode(rewritten.pathname, decodeURIWithPreservedPercent) !== decoded) return tryDecode(path.replace(/%(?![0-9A-Fa-f]{2})/g, "%25"), decodeURIWithPreservedPercent);
      }
      return decoded;
    } else if (charCode === 63 || charCode === 35) break;
  }
  return url.slice(start, i);
};
var getPathNoStrict = (request) => {
  const result = getPath(request);
  return result.length > 1 && result.at(-1) === "/" ? result.slice(0, -1) : result;
};
var mergePath = (base, sub, ...rest) => {
  if (rest.length) sub = mergePath(sub, ...rest);
  return `${base?.[0] === "/" ? "" : "/"}${base}${sub === "/" ? "" : `${base?.at(-1) === "/" ? "" : "/"}${sub?.[0] === "/" ? sub.slice(1) : sub}`}`;
};
var checkOptionalParameter = (path) => {
  if (path.charCodeAt(path.length - 1) !== 63 || !path.includes(":")) return null;
  const segments = path.split("/");
  const results = [];
  let basePath = "";
  segments.forEach((segment) => {
    if (segment !== "" && !/\:/.test(segment)) basePath += "/" + segment;
    else if (/\:/.test(segment)) {
      if (segment.charCodeAt(segment.length - 1) === 63) {
        if (results.length === 0 && basePath === "") results.push("/");
        else results.push(basePath);
        const optionalSegment = segment.slice(0, -1);
        basePath += "/" + optionalSegment;
        results.push(basePath);
      } else basePath += "/" + segment;
    }
  });
  return results.filter((v, i, a) => a.indexOf(v) === i);
};
var tryDecodeURIComponent = (str) => str.indexOf("%") !== -1 ? tryDecode(str, decodeURIComponent_) : str;
var _decodeURI = (value) => {
  if (value.indexOf("+") !== -1) value = value.replace(/\+/g, " ");
  return tryDecodeURIComponent(value);
};
var _getQueryParam = (url, key, multiple) => {
  const hashIndex = url.indexOf("#", 8);
  if (hashIndex !== -1) url = url.slice(0, hashIndex);
  let encoded;
  if (!multiple && key && !/[%+&=]/.test(key)) {
    const queryIndex = url.indexOf("?", 8);
    let keyIndex2 = queryIndex;
    if (keyIndex2 === -1) return;
    if (!url.startsWith(key, keyIndex2 + 1)) keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    while (keyIndex2 !== -1) {
      const trailingKeyCode = url.charCodeAt(keyIndex2 + key.length + 1);
      if (trailingKeyCode === 61 || trailingKeyCode === 38 || isNaN(trailingKeyCode)) {
        if (keyIndex2 > queryIndex && /(?:^|&)[^=&]*[%+]/.test(url.slice(queryIndex + 1, keyIndex2))) break;
        if (trailingKeyCode === 61) {
          const valueIndex = keyIndex2 + key.length + 2;
          const endIndex = url.indexOf("&", valueIndex);
          return _decodeURI(url.slice(valueIndex, endIndex === -1 ? void 0 : endIndex));
        }
        return "";
      }
      keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    }
    encoded = /[%+]/.test(url);
    if (!encoded) return;
  }
  const results = /* @__PURE__ */ Object.create(null);
  encoded ??= /[%+]/.test(url);
  let keyIndex = url.indexOf("?", 8);
  while (keyIndex !== -1) {
    const nextKeyIndex = url.indexOf("&", keyIndex + 1);
    let valueIndex = url.indexOf("=", keyIndex);
    if (valueIndex > nextKeyIndex && nextKeyIndex !== -1) valueIndex = -1;
    let name = url.slice(keyIndex + 1, valueIndex === -1 ? nextKeyIndex === -1 ? void 0 : nextKeyIndex : valueIndex);
    if (encoded) name = _decodeURI(name);
    keyIndex = nextKeyIndex;
    if (name === "") continue;
    let value;
    if (valueIndex === -1) value = "";
    else {
      value = url.slice(valueIndex + 1, nextKeyIndex === -1 ? void 0 : nextKeyIndex);
      if (encoded) value = _decodeURI(value);
    }
    if (multiple) {
      if (!(results[name] && Array.isArray(results[name]))) results[name] = [];
      results[name].push(value);
    } else results[name] ??= value;
  }
  return key ? results[key] : results;
};
var getQueryParam = _getQueryParam;
var getQueryParams = (url, key) => {
  return _getQueryParam(url, key, true);
};
var decodeURIComponent_ = decodeURIComponent;

// node_modules/hono/dist/request.js
var HonoRequest = class {
  /**
  * `.raw` can get the raw Request object.
  *
  * @see {@link https://hono.dev/docs/api/request#raw}
  *
  * @example
  * ```ts
  * // For Cloudflare Workers
  * app.post('/', async (c) => {
  *   const metadata = c.req.raw.cf?.hostMetadata?
  *   ...
  * })
  * ```
  */
  raw;
  #validatedData;
  #matchResult;
  routeIndex = 0;
  /**
  * `.path` can get the pathname of the request.
  *
  * @see {@link https://hono.dev/docs/api/request#path}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const pathname = c.req.path // `/about/me`
  * })
  * ```
  */
  path;
  bodyCache = {};
  constructor(request, path = "/", matchResult = [[]]) {
    this.raw = request;
    this.path = path;
    this.#matchResult = matchResult;
  }
  param(key) {
    return key ? this.#getDecodedParam(key) : this.#getAllDecodedParams();
  }
  #getDecodedParam(key) {
    const paramKey = this.#matchResult[0][this.routeIndex]?.[1][key];
    const param = this.#getParamValue(paramKey);
    return param && tryDecodeURIComponent(param);
  }
  #getAllDecodedParams() {
    const decoded = {};
    const keys = Object.keys(this.#matchResult[0][this.routeIndex]?.[1] ?? {});
    for (const key of keys) {
      const value = this.#getParamValue(this.#matchResult[0][this.routeIndex][1][key]);
      if (value !== void 0) decoded[key] = tryDecodeURIComponent(value);
    }
    return decoded;
  }
  #getParamValue(paramKey) {
    return this.#matchResult[1] ? this.#matchResult[1][paramKey] : paramKey;
  }
  query(key) {
    return getQueryParam(this.url, key);
  }
  queries(key) {
    return getQueryParams(this.url, key);
  }
  header(name) {
    if (name) return this.raw.headers.get(name) ?? void 0;
    const headerData = /* @__PURE__ */ Object.create(null);
    this.raw.headers.forEach((value, key) => {
      headerData[key] = value;
    });
    return headerData;
  }
  async parseBody(options) {
    return parseBody(this, options);
  }
  #cachedBody = (key) => {
    const { bodyCache, raw: raw2 } = this;
    const cachedBody = bodyCache[key];
    if (cachedBody) return cachedBody;
    for (const anyCachedKey in bodyCache) return bodyCache[anyCachedKey].then((body) => {
      if (anyCachedKey === "json") body = JSON.stringify(body);
      const contentType = anyCachedKey === "formData" ? void 0 : raw2.headers.get("content-type");
      return new Response(body, { headers: contentType ? { "Content-Type": contentType } : void 0 })[key]();
    });
    return bodyCache[key] = raw2[key]();
  };
  /**
  * `.json()` can parse Request body of type `application/json`
  *
  * @see {@link https://hono.dev/docs/api/request#json}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.json()
  * })
  * ```
  */
  json() {
    return this.#cachedBody("text").then((text) => JSON.parse(text));
  }
  /**
  * `.text()` can parse Request body of type `text/plain`
  *
  * @see {@link https://hono.dev/docs/api/request#text}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.text()
  * })
  * ```
  */
  text() {
    return this.#cachedBody("text");
  }
  /**
  * `.arrayBuffer()` parse Request body as an `ArrayBuffer`
  *
  * @see {@link https://hono.dev/docs/api/request#arraybuffer}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.arrayBuffer()
  * })
  * ```
  */
  arrayBuffer() {
    return this.#cachedBody("arrayBuffer");
  }
  /**
  * `.bytes()` parses the request body as a `Uint8Array`.
  *
  * @see {@link https://hono.dev/docs/api/request#bytes}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.bytes()
  * })
  * ```
  */
  bytes() {
    return this.#cachedBody("arrayBuffer").then((buffer) => new Uint8Array(buffer));
  }
  /**
  * Parses the request body as a `Blob`.
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.blob();
  * });
  * ```
  * @see https://hono.dev/docs/api/request#blob
  */
  blob() {
    return this.#cachedBody("blob");
  }
  /**
  * Parses the request body as `FormData`.
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.formData();
  * });
  * ```
  * @see https://hono.dev/docs/api/request#formdata
  */
  formData() {
    return this.#cachedBody("formData");
  }
  /**
  * Adds validated data to the request.
  *
  * @param target - The target of the validation.
  * @param data - The validated data to add.
  */
  addValidatedData(target, data) {
    (this.#validatedData ??= {})[target] = data;
  }
  valid(target) {
    return this.#validatedData?.[target];
  }
  /**
  * `.url` can get the request url strings.
  *
  * @see {@link https://hono.dev/docs/api/request#url}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const url = c.req.url // `http://localhost:8787/about/me`
  *   ...
  * })
  * ```
  */
  get url() {
    return this.raw.url;
  }
  /**
  * `.method` can get the method name of the request.
  *
  * @see {@link https://hono.dev/docs/api/request#method}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const method = c.req.method // `GET`
  * })
  * ```
  */
  get method() {
    return this.raw.method;
  }
  get [GET_MATCH_RESULT]() {
    return this.#matchResult;
  }
  /**
  * `.matchedRoutes` can return a matched route in the handler
  *
  * @deprecated
  *
  * Use matchedRoutes helper defined in "hono/route" instead.
  *
  * @see {@link https://hono.dev/docs/api/request#matchedroutes}
  *
  * @example
  * ```ts
  * app.use('*', async function logger(c, next) {
  *   await next()
  *   c.req.matchedRoutes.forEach(({ handler, method, path }, i) => {
  *     const name = handler.name || (handler.length < 2 ? '[handler]' : '[middleware]')
  *     console.log(
  *       method,
  *       ' ',
  *       path,
  *       ' '.repeat(Math.max(10 - path.length, 0)),
  *       name,
  *       i === c.req.routeIndex ? '<- respond from here' : ''
  *     )
  *   })
  * })
  * ```
  */
  get matchedRoutes() {
    return this.#matchResult[0].map(([[, route]]) => route);
  }
  /**
  * `.routePath` can retrieve the path registered within the handler
  *
  * @deprecated
  *
  * Use routePath helper defined in "hono/route" instead.
  *
  * @see {@link https://hono.dev/docs/api/request#routepath}
  *
  * @example
  * ```ts
  * app.get('/posts/:id', (c) => {
  *   return c.json({ path: c.req.routePath })
  * })
  * ```
  */
  get routePath() {
    return this.#matchResult[0].map(([[, route]]) => route)[this.routeIndex].path;
  }
};

// node_modules/hono/dist/utils/html.js
var HtmlEscapedCallbackPhase = {
  Stringify: 1,
  BeforeStream: 2,
  Stream: 3
};
var raw = (value, callbacks) => {
  const escapedString = new String(value);
  escapedString.isEscaped = true;
  escapedString.callbacks = callbacks;
  return escapedString;
};
var resolveCallback = async (str, phase, preserveCallbacks, context, buffer) => {
  if (typeof str === "object" && !(str instanceof String)) {
    if (!(str instanceof Promise)) str = str.toString();
    if (str instanceof Promise) str = await str;
  }
  const callbacks = str.callbacks;
  if (!callbacks?.length) return Promise.resolve(str);
  if (buffer) buffer[0] += str;
  else buffer = [str];
  const resStr = Promise.all(callbacks.map((c) => c({
    phase,
    buffer,
    context
  }))).then((res) => Promise.all(res.filter(Boolean).map((str2) => resolveCallback(str2, phase, false, context, buffer))).then(() => buffer[0]));
  if (preserveCallbacks) return raw(await resStr, callbacks);
  else return resStr;
};

// node_modules/hono/dist/context.js
var TEXT_PLAIN = "text/plain; charset=UTF-8";
var setDefaultContentType = (contentType, headers) => {
  return {
    "Content-Type": contentType,
    ...headers
  };
};
var createResponseInstance = (body, init) => new Response(body, init);
var Context = class {
  #rawRequest;
  #req;
  /**
  * `.env` can get bindings (environment variables, secrets, KV namespaces, D1 database, R2 bucket etc.) in Cloudflare Workers.
  *
  * @see {@link https://hono.dev/docs/api/context#env}
  *
  * @example
  * ```ts
  * // Environment object for Cloudflare Workers
  * app.get('*', async c => {
  *   const counter = c.env.COUNTER
  * })
  * ```
  */
  env = {};
  #var;
  finalized = false;
  /**
  * `.error` can get the error object from the middleware if the Handler throws an error.
  *
  * @see {@link https://hono.dev/docs/api/context#error}
  *
  * @example
  * ```ts
  * app.use('*', async (c, next) => {
  *   await next()
  *   if (c.error) {
  *     // do something...
  *   }
  * })
  * ```
  */
  error;
  #status;
  #executionCtx;
  #res;
  #layout;
  #renderer;
  #notFoundHandler;
  #preparedHeaders;
  #matchResult;
  #path;
  /**
  * Creates an instance of the Context class.
  *
  * @param req - The Request object.
  * @param options - Optional configuration options for the context.
  */
  constructor(req, options) {
    this.#rawRequest = req;
    if (options) {
      this.#executionCtx = options.executionCtx;
      this.env = options.env;
      this.#notFoundHandler = options.notFoundHandler;
      this.#path = options.path;
      this.#matchResult = options.matchResult;
    }
  }
  /**
  * `.req` is the instance of {@link HonoRequest}.
  */
  get req() {
    this.#req ??= new HonoRequest(this.#rawRequest, this.#path, this.#matchResult);
    return this.#req;
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#event}
  * The FetchEvent associated with the current request.
  *
  * @throws Will throw an error if the context does not have a FetchEvent.
  */
  get event() {
    if (this.#executionCtx && "respondWith" in this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no FetchEvent");
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#executionctx}
  * The ExecutionContext associated with the current request.
  *
  * @throws Will throw an error if the context does not have an ExecutionContext.
  */
  get executionCtx() {
    if (this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no ExecutionContext");
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#res}
  * The Response object for the current request.
  */
  get res() {
    return this.#res ||= createResponseInstance(null, { headers: this.#preparedHeaders ??= new Headers() });
  }
  /**
  * Sets the Response object for the current request.
  *
  * @param _res - The Response object to set.
  */
  set res(_res) {
    if (this.#res && _res) {
      _res = createResponseInstance(_res.body, _res);
      for (const [k, v] of this.#res.headers.entries()) {
        if (k === "content-type") continue;
        if (k === "set-cookie") {
          const cookies = this.#res.headers.getSetCookie();
          _res.headers.delete("set-cookie");
          for (const cookie of cookies) _res.headers.append("set-cookie", cookie);
        } else _res.headers.set(k, v);
      }
    }
    this.#res = _res;
    this.finalized = true;
  }
  /**
  * `.render()` can create a response within a layout.
  *
  * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
  *
  * @example
  * ```ts
  * app.get('/', (c) => {
  *   return c.render('Hello!')
  * })
  * ```
  */
  render = (...args) => {
    this.#renderer ??= (content) => this.html(content);
    return this.#renderer(...args);
  };
  /**
  * Sets the layout for the response.
  *
  * @param layout - The layout to set.
  * @returns The layout function.
  */
  setLayout = (layout) => this.#layout = layout;
  /**
  * Gets the current layout for the response.
  *
  * @returns The current layout function.
  */
  getLayout = () => this.#layout;
  /**
  * `.setRenderer()` can set the layout in the custom middleware.
  *
  * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
  *
  * @example
  * ```tsx
  * app.use('*', async (c, next) => {
  *   c.setRenderer((content) => {
  *     return c.html(
  *       <html>
  *         <body>
  *           <p>{content}</p>
  *         </body>
  *       </html>
  *     )
  *   })
  *   await next()
  * })
  * ```
  */
  setRenderer = (renderer) => {
    this.#renderer = renderer;
  };
  /**
  * `.header()` can set headers.
  *
  * @see {@link https://hono.dev/docs/api/context#header}
  *
  * @example
  * ```ts
  * app.get('/welcome', (c) => {
  *   // Set headers
  *   c.header('X-Message', 'Hello!')
  *   c.header('Content-Type', 'text/plain')
  *
  *   // Append multiple headers using the append option (e.g. Vary)
  *   c.header('Vary', 'Accept-Encoding', { append: true })
  *   c.header('Vary', 'User-Agent', { append: true })
  *
  *   return c.body('Thank you for coming')
  * })
  * ```
  */
  header = (name, value, options) => {
    if (this.finalized && !this.#res.bodyUsed) this.#res = createResponseInstance(this.#res.body, this.#res);
    const headers = this.#res ? this.#res.headers : this.#preparedHeaders ??= new Headers();
    if (value === void 0) headers.delete(name);
    else if (options?.append) headers.append(name, value);
    else headers.set(name, value);
  };
  status = (status) => {
    this.#status = status;
  };
  /**
  * `.set()` can set the value specified by the key.
  *
  * @see {@link https://hono.dev/docs/api/context#set-get}
  *
  * @example
  * ```ts
  * app.use('*', async (c, next) => {
  *   c.set('message', 'Hono is hot!!')
  *   await next()
  * })
  * ```
  */
  set = (key, value) => {
    this.#var ??= /* @__PURE__ */ new Map();
    this.#var.set(key, value);
  };
  /**
  * `.get()` can use the value specified by the key.
  *
  * @see {@link https://hono.dev/docs/api/context#set-get}
  *
  * @example
  * ```ts
  * app.get('/', (c) => {
  *   const message = c.get('message')
  *   return c.text(`The message is "${message}"`)
  * })
  * ```
  */
  get = (key) => {
    return this.#var ? this.#var.get(key) : void 0;
  };
  /**
  * `.var` can access the value of a variable.
  *
  * @see {@link https://hono.dev/docs/api/context#var}
  *
  * @example
  * ```ts
  * const result = c.var.client.oneMethod()
  * ```
  */
  get var() {
    if (!this.#var) return {};
    return Object.fromEntries(this.#var);
  }
  #newResponse(data, arg, headers) {
    let responseHeaders = this.#res ? new Headers(this.#res.headers) : this.#preparedHeaders;
    if (typeof arg === "object" && arg.headers) {
      responseHeaders ??= new Headers();
      for (const [key, value] of new Headers(arg.headers)) if (key === "set-cookie") responseHeaders.append(key, value);
      else responseHeaders.set(key, value);
    }
    if (headers) {
      if (!responseHeaders) {
        let count = 0;
        for (const k in headers) if (++count > 1 || typeof headers[k] !== "string") {
          responseHeaders = new Headers();
          break;
        }
      }
      if (responseHeaders) for (const k in headers) {
        const v = headers[k];
        if (typeof v === "string") responseHeaders.set(k, v);
        else {
          responseHeaders.delete(k);
          for (const v2 of v) responseHeaders.append(k, v2);
        }
      }
    }
    const status = typeof arg === "number" ? arg : arg?.status ?? this.#status;
    return createResponseInstance(data, {
      status,
      headers: responseHeaders ?? headers
    });
  }
  newResponse = (...args) => this.#newResponse(...args);
  /**
  * `.body()` can return the HTTP response.
  * You can set headers with `.header()` and set HTTP status code with `.status`.
  * This can also be set in `.text()`, `.json()` and so on.
  *
  * @see {@link https://hono.dev/docs/api/context#body}
  *
  * @example
  * ```ts
  * app.get('/welcome', (c) => {
  *   // Set headers
  *   c.header('X-Message', 'Hello!')
  *   c.header('Content-Type', 'text/plain')
  *   // Set HTTP status code
  *   c.status(201)
  *
  *   // Return the response body
  *   return c.body('Thank you for coming')
  * })
  * ```
  */
  body = (data, arg, headers) => this.#newResponse(data, arg, headers);
  /**
  * `.text()` can render text as `Content-Type:text/plain`.
  *
  * @see {@link https://hono.dev/docs/api/context#text}
  *
  * @example
  * ```ts
  * app.get('/say', (c) => {
  *   return c.text('Hello!')
  * })
  * ```
  */
  text = (text, arg, headers) => {
    return !this.#preparedHeaders && !this.#status && !arg && !headers && !this.finalized ? new Response(text) : this.#newResponse(text, arg, setDefaultContentType(TEXT_PLAIN, headers));
  };
  /**
  * `.json()` can render JSON as `Content-Type:application/json`.
  *
  * @see {@link https://hono.dev/docs/api/context#json}
  *
  * @example
  * ```ts
  * app.get('/api', (c) => {
  *   return c.json({ message: 'Hello!' })
  * })
  * ```
  */
  json = (object, arg, headers) => {
    return this.#newResponse(JSON.stringify(object), arg, setDefaultContentType("application/json", headers));
  };
  html = (html, arg, headers) => {
    const res = (html2) => this.#newResponse(html2, arg, setDefaultContentType("text/html; charset=UTF-8", headers));
    return typeof html === "object" ? resolveCallback(html, HtmlEscapedCallbackPhase.Stringify, false, {}).then(res) : res(html);
  };
  /**
  * `.redirect()` can Redirect, default status code is 302.
  *
  * @see {@link https://hono.dev/docs/api/context#redirect}
  *
  * @example
  * ```ts
  * app.get('/redirect', (c) => {
  *   return c.redirect('/')
  * })
  * app.get('/redirect-permanently', (c) => {
  *   return c.redirect('/', 301)
  * })
  * ```
  */
  redirect = (location, status) => {
    const locationString = String(location);
    this.header("Location", !/[^\x00-\xFF]/.test(locationString) ? locationString : encodeURI(locationString));
    return this.newResponse(null, status ?? 302);
  };
  /**
  * `.notFound()` can return the Not Found Response.
  *
  * @see {@link https://hono.dev/docs/api/context#notfound}
  *
  * @example
  * ```ts
  * app.get('/notfound', (c) => {
  *   return c.notFound()
  * })
  * ```
  */
  notFound = () => {
    this.#notFoundHandler ??= () => createResponseInstance();
    return this.#notFoundHandler(this);
  };
};

// node_modules/hono/dist/compose.js
var compose = (middleware, onError, onNotFound) => {
  return (context, next) => {
    let index = -1;
    return dispatch(0);
    async function dispatch(i) {
      if (i <= index) throw new Error("next() called multiple times");
      index = i;
      let res;
      let isError = false;
      let handler;
      if (middleware[i]) {
        handler = middleware[i][0][0];
        context.req.routeIndex = i;
      } else handler = i === middleware.length && next || void 0;
      if (handler) try {
        res = await handler(context, () => dispatch(i + 1));
      } catch (err) {
        if (err instanceof Error && onError) {
          context.error = err;
          res = await onError(err, context);
          isError = true;
        } else throw err;
      }
      else if (context.finalized === false && onNotFound) res = await onNotFound(context);
      if (res && (context.finalized === false || isError)) context.res = res;
      return context;
    }
  };
};

// node_modules/hono/dist/helper/route/index.js
var matchedRoutes = (c) => c.req[GET_MATCH_RESULT][0].map(([[, route]]) => route);
var routePath = (c, index) => matchedRoutes(c).at(index ?? c.req.routeIndex)?.path ?? "";

// node_modules/hono/dist/router.js
var METHODS = [
  "get",
  "post",
  "put",
  "delete",
  "options",
  "patch",
  "query"
];
var MESSAGE_MATCHER_IS_ALREADY_BUILT = "Can not add a route since the matcher is already built.";
var UnsupportedPathError = class extends Error {
};

// node_modules/hono/dist/utils/constants.js
var COMPOSED_HANDLER = "__COMPOSED_HANDLER";

// node_modules/hono/dist/utils/mount.js
var countTrailingSlashes = (path) => {
  let index = path.length;
  while (index > 0 && path.charCodeAt(index - 1) === 47) index--;
  return path.length - index;
};
var getPathPrefixLength = (c, pathPrefix, routePath2) => {
  if (!/[:*]/.test(pathPrefix)) return pathPrefix.length;
  const path = c.req.path;
  const matchResult = c.req[GET_MATCH_RESULT];
  const paramNames = /* @__PURE__ */ new Set();
  let length = 0;
  for (const part of splitRoutingPath(pathPrefix)) {
    if (part[0] === ":" && part.endsWith("}?")) throw new Error(`mount(): Optional regular expression parameters are not supported in "${routePath2}".`);
    const pattern = getPattern(part);
    if (pattern && pattern !== "*") {
      const name = pattern[1];
      if (paramNames.has(name)) throw new Error(`mount(): Duplicate path parameter "${name}" in "${routePath2}".`);
      paramNames.add(name);
    }
    if (pattern && pattern !== "*" && pattern[2] !== true) {
      const value = matchResult.length === 2 ? matchResult[1][matchResult[0][c.req.routeIndex][1][pattern[1]]] : matchResult[0][c.req.routeIndex][1][pattern[1]];
      length += value.length + 1;
    } else if (pattern || part.endsWith("*")) {
      const end = path.indexOf("/", length + 1);
      length = end === -1 ? path.length : end;
    } else length += part.length + 1;
  }
  return length;
};
var createMountedRequest = (c, pathPrefix, routePath2) => {
  if (/[^/]\*$/.test(routePath2)) throw new Error(`mount(): Wildcard must follow "/" in "${routePath2}".`);
  const prefixLength = getPathPrefixLength(c, pathPrefix, routePath2);
  const path = c.req.path.slice(prefixLength) || "/";
  if (prefixLength > c.req.path.length || path[0] !== "/" || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(path)) throw new HTTPException(400, { message: "Invalid mounted path" });
  const rawUrl = c.req.raw.url;
  if (/^[^/?#]*\/\/[^/?#\\]*[?#\\]/.test(rawUrl)) throw new HTTPException(400, { message: "Invalid mounted path" });
  const rawPathEnd = rawUrl.search(/[?#]/);
  const rawTrailingSlashes = countTrailingSlashes(rawPathEnd === -1 ? rawUrl : rawUrl.slice(0, rawPathEnd));
  if (rawTrailingSlashes > 1 && countTrailingSlashes(c.req.path) === rawTrailingSlashes - 1) throw new HTTPException(400, { message: "Invalid mounted path" });
  const url = new URL(rawUrl);
  url.pathname = path.replace(/[\\\t\n\r]/g, encodeURIComponent);
  if (path.includes("%")) {
    let decoded;
    try {
      decoded = decodeURI(path);
    } catch {
    }
    if (decoded === void 0) {
      if (tryDecode(url.pathname, (value) => decodeURI(value.replace(/%25/g, "%2525"))) !== path) throw new HTTPException(400, { message: "Invalid mounted path" });
    }
  }
  return new Request(url, c.req.raw);
};

// node_modules/hono/dist/hono-base.js
var notFoundHandler = (c) => {
  return c.text("404 Not Found", 404);
};
var errorHandler = (err, c) => {
  if ("getResponse" in err) {
    const res = err.getResponse();
    return c.newResponse(res.body, res);
  }
  console.error(err);
  return c.text("Internal Server Error", 500);
};
var Hono = class Hono2 {
  get;
  post;
  put;
  delete;
  options;
  patch;
  query;
  all;
  on;
  use;
  router;
  getPath;
  _basePath = "/";
  #path = "/";
  routes = [];
  constructor(options = {}) {
    [...METHODS, "all"].forEach((method) => {
      this[method] = (args1, ...args) => {
        const methodName = method.toUpperCase();
        if (typeof args1 === "string") this.#path = args1;
        else this.#addRoute(methodName, this.#path, args1);
        args.forEach((handler) => {
          this.#addRoute(methodName, this.#path, handler);
        });
        return this;
      };
    });
    this.on = (method, path, ...handlers) => {
      for (const p of [path].flat()) {
        this.#path = p;
        for (const m of [method].flat()) {
          const methodName = m.toUpperCase();
          for (const handler of handlers) this.#addRoute(methodName, this.#path, handler);
        }
      }
      return this;
    };
    this.use = (arg1, ...handlers) => {
      if (typeof arg1 === "string") this.#path = arg1;
      else {
        this.#path = "*";
        handlers.unshift(arg1);
      }
      handlers.forEach((handler) => {
        this.#addRoute("ALL", this.#path, handler);
      });
      return this;
    };
    const { strict, ...optionsWithoutStrict } = options;
    Object.assign(this, optionsWithoutStrict);
    this.getPath = strict ?? true ? options.getPath ?? getPath : getPathNoStrict;
  }
  #clone() {
    const clone = new Hono2({
      router: this.router,
      getPath: this.getPath
    });
    clone.errorHandler = this.errorHandler;
    clone.#notFoundHandler = this.#notFoundHandler;
    clone.routes = this.routes;
    return clone;
  }
  #notFoundHandler = notFoundHandler;
  errorHandler = errorHandler;
  /**
  * `.route()` allows grouping other Hono instance in routes.
  *
  * @see {@link https://hono.dev/docs/api/routing#grouping}
  *
  * @param {string} path - base Path
  * @param {Hono} app - other Hono instance
  * @returns {Hono} routed Hono instance
  *
  * @example
  * ```ts
  * const app = new Hono()
  * const app2 = new Hono()
  *
  * app2.get("/user", (c) => c.text("user"))
  * app.route("/api", app2) // GET /api/user
  * ```
  */
  route(path, app2) {
    const subApp = this.basePath(path);
    app2.routes.map((r) => {
      let handler;
      if (app2.errorHandler === errorHandler) handler = r.handler;
      else {
        handler = async (c, next) => (await compose([], app2.errorHandler)(c, () => r.handler(c, next))).res;
        handler[COMPOSED_HANDLER] = r.handler;
      }
      subApp.#addRoute(r.method, r.path, handler, r.basePath);
    });
    return this;
  }
  /**
  * `.basePath()` allows base paths to be specified.
  *
  * @see {@link https://hono.dev/docs/api/routing#base-path}
  *
  * @param {string} path - base Path
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * const api = new Hono().basePath('/api')
  * ```
  */
  basePath(path) {
    const subApp = this.#clone();
    subApp._basePath = mergePath(this._basePath, path);
    return subApp;
  }
  /**
  * `.onError()` handles an error and returns a customized Response.
  *
  * @see {@link https://hono.dev/docs/api/hono#error-handling}
  *
  * @param {ErrorHandler} handler - request Handler for error
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * app.onError((err, c) => {
  *   console.error(`${err}`)
  *   return c.text('Custom Error Message', 500)
  * })
  * ```
  */
  onError = (handler) => {
    this.errorHandler = handler;
    return this;
  };
  /**
  * `.notFound()` allows you to customize a Not Found Response.
  *
  * @see {@link https://hono.dev/docs/api/hono#not-found}
  *
  * @param {NotFoundHandler} handler - request handler for not-found
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * app.notFound((c) => {
  *   return c.text('Custom 404 Message', 404)
  * })
  * ```
  */
  notFound = (handler) => {
    this.#notFoundHandler = handler;
    return this;
  };
  /**
  * `.mount()` allows you to mount applications built with other frameworks into your Hono application.
  *
  * @deprecated Use `mount()` from `hono/mount` instead. `.mount()` will be removed in v5.
  *
  * @see {@link https://hono.dev/docs/api/hono#mount}
  *
  * @param {string} path - base Path
  * @param {Function} applicationHandler - other Request Handler
  * @param {MountOptions} [options] - options of `.mount()`
  * @returns {Hono} mounted Hono instance
  * @throws {Error} If automatic request rewriting encounters duplicate path parameter names or an optional regular expression parameter.
  * @throws {HTTPException} With status 400 if automatic request rewriting cannot safely preserve the routed path.
  *
  * @example
  * ```ts
  * import { Router as IttyRouter } from 'itty-router'
  * import { Hono } from 'hono'
  * // Create itty-router application
  * const ittyRouter = IttyRouter()
  * // GET /itty-router/hello
  * ittyRouter.get('/hello', () => new Response('Hello from itty-router'))
  *
  * const app = new Hono()
  * app.mount('/itty-router', ittyRouter.handle)
  * ```
  *
  * @example
  * ```ts
  * const app = new Hono()
  * // Send the request to another application without modification.
  * app.mount('/app', anotherApp, {
  *   replaceRequest: (req) => req,
  * })
  * ```
  */
  mount(path, applicationHandler, options) {
    let replaceRequest;
    let optionHandler;
    if (options) {
      if (typeof options === "function") optionHandler = options;
      else {
        optionHandler = options.optionHandler;
        if (options.replaceRequest === false) replaceRequest = (request) => request;
        else replaceRequest = options.replaceRequest;
      }
    }
    const getOptions = optionHandler ? (c) => {
      const options2 = optionHandler(c);
      return Array.isArray(options2) ? options2 : [options2];
    } : (c) => {
      let executionContext = void 0;
      try {
        executionContext = c.executionCtx;
      } catch {
      }
      return [c.env, executionContext];
    };
    const defaultReplaceRequest = (c) => {
      const mountedRoutePath = routePath(c);
      return createMountedRequest(c, mountedRoutePath.replace(/\/?\*$/, ""), mountedRoutePath);
    };
    const handler = async (c, next) => {
      const res = await applicationHandler(replaceRequest ? replaceRequest(c.req.raw) : defaultReplaceRequest(c), ...getOptions(c));
      if (res) return res;
      await next();
    };
    this.#addRoute("ALL", /(?:^|\/)\*$/.test(path) ? path : mergePath(path, "*"), handler);
    return this;
  }
  #addRoute(method, path, handler, baseRoutePath) {
    path = mergePath(this._basePath, path);
    const r = {
      basePath: baseRoutePath !== void 0 ? mergePath(this._basePath, baseRoutePath) : this._basePath,
      path,
      method,
      handler
    };
    this.router.add(method, path, [handler, r]);
    this.routes.push(r);
  }
  #handleError(err, c) {
    if (err instanceof Error) return this.errorHandler(err, c);
    throw err;
  }
  #dispatch(request, executionCtx, env, method) {
    if (method === "HEAD") return (async () => new Response(null, await this.#dispatch(request, executionCtx, env, "GET")))();
    const path = this.getPath(request, { env });
    const matchResult = this.router.match(method, path);
    const c = new Context(request, {
      path,
      matchResult,
      env,
      executionCtx,
      notFoundHandler: this.#notFoundHandler
    });
    if (matchResult[0].length === 1) {
      let res;
      try {
        res = matchResult[0][0][0][0](c, async () => {
          c.res = await this.#notFoundHandler(c);
        });
      } catch (err) {
        return this.#handleError(err, c);
      }
      return res instanceof Promise ? res.then((resolved) => resolved || (c.finalized ? c.res : this.#notFoundHandler(c))).catch((err) => this.#handleError(err, c)) : res ?? this.#notFoundHandler(c);
    }
    const composed = compose(matchResult[0], this.errorHandler, this.#notFoundHandler);
    return (async () => {
      try {
        const context = await composed(c);
        if (!context.finalized) throw new Error("Context is not finalized. Did you forget to return a Response object or `await next()`?");
        return context.res;
      } catch (err) {
        return this.#handleError(err, c);
      }
    })();
  }
  /**
  * `.fetch()` will be entry point of your app.
  *
  * @see {@link https://hono.dev/docs/api/hono#fetch}
  *
  * @param {Request} request - request Object of request
  * @param {Env} env - env Object
  * @param {ExecutionContext} executionCtx - context of execution
  * @returns {Response | Promise<Response>} response of request
  *
  */
  fetch = (request, ...rest) => {
    return this.#dispatch(request, rest[1], rest[0], request.method);
  };
  /**
  * `.request()` is a useful method for testing.
  * You can pass a URL or pathname to send a GET request.
  * app will return a Response object.
  * ```ts
  * test('GET /hello is ok', async () => {
  *   const res = await app.request('/hello')
  *   expect(res.status).toBe(200)
  * })
  * ```
  * @see https://hono.dev/docs/api/hono#request
  */
  request = (input, requestInit, Env, executionCtx) => {
    if (input instanceof Request) return this.fetch(requestInit ? new Request(input, requestInit) : input, Env, executionCtx);
    input = input.toString();
    return this.fetch(new Request(/^https?:\/\//.test(input) ? input : `http://localhost${mergePath("/", input)}`, requestInit), Env, executionCtx);
  };
  /**
  * `.fire()` automatically adds a global fetch event listener.
  * This can be useful for environments that adhere to the Service Worker API, such as non-ES module Cloudflare Workers.
  * @deprecated
  * Use `fire` from `hono/service-worker` instead.
  * ```ts
  * import { Hono } from 'hono'
  * import { fire } from 'hono/service-worker'
  *
  * const app = new Hono()
  * // ...
  * fire(app)
  * ```
  * @see https://hono.dev/docs/api/hono#fire
  * @see https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
  * @see https://developers.cloudflare.com/workers/reference/migrate-to-module-workers/
  */
  fire = () => {
    addEventListener("fetch", (event) => {
      event.respondWith(this.#dispatch(event.request, event, void 0, event.request.method));
    });
  };
};

// node_modules/hono/dist/router/utils.js
var createNullObject = () => /* @__PURE__ */ Object.create(null);

// node_modules/hono/dist/router/reg-exp-router/matcher.js
var emptyParam = [];
function match(method, path) {
  const matchers = this.buildAllMatchers();
  const match2 = (method2, path2) => {
    const matcher = matchers[method2] || matchers["ALL"];
    const staticMatch = matcher[2][path2];
    if (staticMatch) return staticMatch;
    const match3 = path2.match(matcher[0]);
    if (!match3) return [[], emptyParam];
    const index = match3.indexOf("", 1);
    return [matcher[1][index], match3];
  };
  this.match = match2;
  return match2(method, path);
}

// node_modules/hono/dist/router/reg-exp-router/node.js
var LABEL_REG_EXP_STR = "[^/]+";
var ONLY_WILDCARD_REG_EXP_STR = "[^]*";
var TAIL_WILDCARD_REG_EXP_STR = "(?:|/[^]*)";
var PATH_ERROR = Symbol();
var regExpMetaChars = /* @__PURE__ */ new Set(".\\+*[^]$()");
function compareKey(a, b) {
  if (a.length === 1) return b.length === 1 ? a < b ? -1 : 1 : -1;
  if (b.length === 1) return 1;
  if (a === "[^]*" || a === "(?:|/[^]*)") return b === "[^]*" ? -1 : 1;
  else if (b === "[^]*" || b === "(?:|/[^]*)") return -1;
  if (a === "[^/]+") return 1;
  else if (b === "[^/]+") return -1;
  return a.length === b.length ? a < b ? -1 : 1 : b.length - a.length;
}
var Node = class Node2 {
  #index;
  #varIndex;
  #children = createNullObject();
  insert(tokens, index, paramMap, context, keys) {
    let node = this;
    for (let i = 0, len = tokens.length; i < len; i++) {
      const token = tokens[i];
      const pattern = token.length === 1 ? token === "*" ? i === len - 1 ? [
        "",
        "",
        ONLY_WILDCARD_REG_EXP_STR
      ] : [
        "",
        "",
        LABEL_REG_EXP_STR
      ] : null : token === "/*" ? [
        "",
        "",
        TAIL_WILDCARD_REG_EXP_STR
      ] : token.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
      let nextNode;
      if (pattern) {
        const name = pattern[1];
        let regexpStr = pattern[2] || "[^/]+";
        if (name && pattern[2]) {
          if (new RegExp(regexpStr).test("")) throw PATH_ERROR;
          regexpStr = regexpStr.replace(/^\((?!\?:)(?=[^)]+\)$)/, "(?:");
          if (/\((?!\?:)/.test(regexpStr)) throw PATH_ERROR;
          if (regexpStr.length === 1 && regExpMetaChars.has(regexpStr)) throw PATH_ERROR;
        }
        keys.push(regexpStr);
        nextNode = node.#children[regexpStr];
        if (!nextNode) {
          if (regexpStr !== "[^]*" && regexpStr !== "(?:|/[^]*)") {
            for (const k in node.#children) if ((regexpStr.length > 1 || k.length > 1) && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          }
          nextNode = node.#children[regexpStr] = new Node2();
        }
        if (name !== "") {
          nextNode.#varIndex ??= context.varIndex++;
          paramMap.push([name, nextNode.#varIndex]);
        }
      } else {
        keys.push(token);
        nextNode = node.#children[token];
        if (!nextNode) {
          for (const k in node.#children) if (k.length > 1 && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          nextNode = node.#children[token] = new Node2();
        }
      }
      node = nextNode;
    }
    if (node.#index !== void 0) throw PATH_ERROR;
    node.#index = index;
  }
  buildRegExpStr() {
    const strList = Object.keys(this.#children).sort(compareKey).map((k) => {
      const c = this.#children[k];
      const childStr = c.buildRegExpStr();
      return childStr === "" ? "" : (typeof c.#varIndex === "number" ? `(${k})@${c.#varIndex}` : regExpMetaChars.has(k) ? `\\${k}` : k) + childStr;
    }).filter(Boolean);
    if (typeof this.#index === "number" && this.#index !== -1) strList.unshift(`#${this.#index}`);
    if (strList.length === 0) return "";
    if (strList.length === 1) return strList[0];
    return "(?:" + strList.join("|") + ")";
  }
};

// node_modules/hono/dist/router/reg-exp-router/trie.js
var Trie = class {
  #context = { varIndex: 0 };
  #root = new Node();
  #index = 0;
  paths = createNullObject();
  insert(path, isStatic) {
    const keys = [];
    if (isStatic) {
      this.#root.insert(path.split(""), -1, [], this.#context, keys);
      this.paths[path] = [
        -1,
        [],
        keys
      ];
      return;
    }
    const paramAssoc = [];
    const groups = [];
    let markedPath = path;
    for (let i = 0; ; ) {
      let replaced = false;
      markedPath = markedPath.replace(/\{(?:\{[\d,]+\}|[^}])+\}/g, (m) => {
        const mark = `@\\${i}`;
        groups[i] = [mark, m];
        i++;
        replaced = true;
        return mark;
      });
      if (!replaced) break;
    }
    const tokens = markedPath.match(/(?::[^\/]+)|(?:\/\*$)|./gs) || [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const [mark] = groups[i];
      for (let j = tokens.length - 1; j >= 0; j--) if (tokens[j].indexOf(mark) !== -1) {
        tokens[j] = tokens[j].replace(mark, groups[i][1]);
        break;
      }
    }
    this.#root.insert(tokens, this.#index, paramAssoc, this.#context, keys);
    this.paths[path] = [
      this.#index++,
      paramAssoc,
      keys
    ];
  }
  buildRegExp() {
    let regexp = this.#root.buildRegExpStr();
    if (regexp === "") return [
      /^$/,
      [],
      []
    ];
    let captureIndex = 0;
    const indexReplacementMap = [];
    const paramReplacementMap = [];
    regexp = regexp.replace(/#(\d+)|@(\d+)|\.\*\$/g, (_, handlerIndex, paramIndex) => {
      if (handlerIndex !== void 0) {
        indexReplacementMap[++captureIndex] = Number(handlerIndex);
        return "$()";
      }
      if (paramIndex !== void 0) {
        paramReplacementMap[Number(paramIndex)] = ++captureIndex;
        return "";
      }
      return "";
    });
    return [
      new RegExp(`^${regexp}`),
      indexReplacementMap,
      paramReplacementMap
    ];
  }
};

// node_modules/hono/dist/router/reg-exp-router/router.js
function endsWithWildcard(keys) {
  const tail = keys[keys.length - 1];
  return tail === "[^]*" || tail === "(?:|/[^]*)";
}
function covers(wildcard, target) {
  const last = wildcard.length - 1;
  for (let i = 0; i < last; i++) if (wildcard[i] !== target[i]) return false;
  return wildcard[last] === "[^]*" || target.length === last || target[last] === "/";
}
var RegExpRouter = class {
  name = "RegExpRouter";
  #handlers;
  #tries;
  constructor() {
    this.#handlers = { ["ALL"]: [] };
    this.#tries = { ["ALL"]: new Trie() };
  }
  #insertPath(method, path) {
    try {
      this.#tries[method].insert(path, !/\*|\/:/.test(path));
    } catch (e) {
      throw e === PATH_ERROR ? new UnsupportedPathError(path) : e;
    }
  }
  add(method, path, handler) {
    const handlers = this.#handlers;
    if (!handlers) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    const tries = this.#tries;
    if (!handlers[method]) {
      tries[method] = new Trie();
      handlers[method] = [...handlers["ALL"]];
      for (const p in tries["ALL"].paths) this.#insertPath(method, p);
    }
    if (path === "/*") path = "*";
    const methods = method === "ALL" ? Object.keys(handlers) : [method];
    const paths = checkOptionalParameter(path) || [path];
    for (const path2 of paths) for (const m of methods) {
      if (!tries[m].paths[path2]) this.#insertPath(m, path2);
      handlers[m].push([handler, path2]);
    }
  }
  match = match;
  buildAllMatchers() {
    const matchers = createNullObject();
    for (const method of Object.keys(this.#handlers)) matchers[method] = this.#buildMatcher(method);
    this.#handlers = this.#tries = void 0;
    return matchers;
  }
  #buildMatcher(method) {
    const handlers = this.#handlers[method];
    const trie = this.#tries[method];
    const staticMap = createNullObject();
    const handlerData = [];
    const [regexp, indexReplacementMap, paramReplacementMap] = trie.buildRegExp();
    const own = createNullObject();
    const entries = handlers.map(([h, p], i) => {
      (own[p] ??= []).push(i);
      return [h, trie.paths[p][1].reduceRight((map, [key, varIndex]) => {
        map[key] = paramReplacementMap[varIndex];
        return map;
      }, createNullObject())];
    });
    const wildcards = Object.keys(own).filter((p) => endsWithWildcard(trie.paths[p][2]));
    for (const path in trie.paths) {
      const [index, , keys] = trie.paths[path];
      const indexes = [...own[path]];
      for (const p of wildcards) if (p !== path && covers(trie.paths[p][2], keys)) indexes.push(...own[p]);
      const data = indexes.sort((a, b) => a - b).map((i) => entries[i]);
      if (index === -1) {
        const last = Math.max(-1, ...data.flatMap(([, map]) => Object.values(map)));
        staticMap[path] = [data, last === -1 ? emptyParam : path.match(regexp).slice(0, last + 1)];
      } else handlerData[index] = data;
    }
    return [
      regexp,
      indexReplacementMap.map((i) => handlerData[i]),
      staticMap
    ];
  }
};

// node_modules/hono/dist/router/smart-router/router.js
var SmartRouter = class {
  name = "SmartRouter";
  #routers = [];
  #routes = [];
  constructor(init) {
    this.#routers = init.routers;
  }
  add(method, path, handler) {
    if (!this.#routes) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    this.#routes.push([
      method,
      path,
      handler
    ]);
  }
  match(method, path) {
    if (!this.#routes) throw new Error("Fatal error");
    const routers = this.#routers;
    const routes = this.#routes;
    const len = routers.length;
    let i = 0;
    let res;
    for (; i < len; i++) {
      const router = routers[i];
      try {
        for (let i2 = 0, len2 = routes.length; i2 < len2; i2++) router.add(...routes[i2]);
        res = router.match(method, path);
      } catch (e) {
        if (e instanceof UnsupportedPathError) continue;
        throw e;
      }
      this.match = router.match.bind(router);
      this.#routers = [router];
      this.#routes = void 0;
      break;
    }
    if (i === len) throw new Error("Fatal error");
    this.name = `SmartRouter + ${this.activeRouter.name}`;
    return res;
  }
  get activeRouter() {
    if (this.#routes || this.#routers.length !== 1) throw new Error("No active router has been determined yet.");
    return this.#routers[0];
  }
};

// node_modules/hono/dist/router/trie-router/node.js
var emptyParams = createNullObject();
var order = 0;
var Node3 = class Node4 {
  #methods = [];
  #children = createNullObject();
  #patterns = [];
  #pattern;
  #params = emptyParams;
  insert(method, path, handler) {
    let curNode = this;
    const parts = splitRoutingPath(path);
    const possibleKeys = /* @__PURE__ */ new Set();
    let i = 0;
    for (const p of parts) {
      const nextP = parts[++i];
      const pattern = getPattern(p, nextP) || (nextP === void 0 && p && p.indexOf("*") === p.length - 1 ? p : null);
      const isParam = Array.isArray(pattern);
      const key = isParam ? pattern[0] : pattern || p;
      const child = curNode.#children[key] ||= new Node4();
      if (pattern && !child.#pattern) {
        child.#pattern = pattern;
        curNode.#patterns.push(child);
      }
      curNode = child;
      if (isParam) possibleKeys.add(pattern[1]);
    }
    const methodMap = createNullObject();
    methodMap[method] = {
      handler,
      possibleKeys: [...possibleKeys],
      score: ++order
    };
    curNode.#methods.push(methodMap);
  }
  #pushHandlerSets(handlerSets, node, method, nodeParams, params) {
    for (let i = 0, len = node.#methods.length; i < len; i++) {
      const m = node.#methods[i];
      const handlerSet = m[method] || m["ALL"];
      if (handlerSet) {
        handlerSet.params = createNullObject();
        handlerSets.push(handlerSet);
        for (let i2 = 0, len2 = handlerSet.possibleKeys.length; i2 < len2; i2++) {
          const key = handlerSet.possibleKeys[i2];
          handlerSet.params[key] = params?.[key] && !i2 ? params[key] : nodeParams[key] ?? params?.[key];
        }
      }
    }
  }
  search(method, path) {
    const handlerSets = [];
    this.#params = emptyParams;
    let curNodes = [this];
    const parts = splitPath(path);
    const curNodesQueue = [];
    const len = parts.length;
    let partOffsets = null;
    for (let i = 0; i < len; i++) {
      const part = parts[i];
      const isLast = i === len - 1;
      const tempNodes = [];
      for (let j = 0, len2 = curNodes.length; j < len2; j++) {
        const node = curNodes[j];
        const nextNode = node.#children[part];
        if (nextNode) {
          nextNode.#params = node.#params;
          if (isLast) {
            if (nextNode.#children["*"]) this.#pushHandlerSets(handlerSets, nextNode.#children["*"], method, node.#params);
            this.#pushHandlerSets(handlerSets, nextNode, method, node.#params);
          } else tempNodes.push(nextNode);
        }
        for (const child of node.#patterns) {
          const pattern = child.#pattern;
          const params = node.#params === emptyParams ? {} : { ...node.#params };
          if (typeof pattern === "string") {
            if (pattern === "*" || part.startsWith(pattern.slice(0, -1))) {
              this.#pushHandlerSets(handlerSets, child, method, node.#params);
              if (pattern === "*" && part !== "") {
                child.#params = params;
                tempNodes.push(child);
              }
            }
            continue;
          }
          const [, name, matcher] = pattern;
          if (!part && matcher === true) continue;
          if (matcher !== true) {
            if (!partOffsets) {
              partOffsets = [];
              let offset = path[0] === "/" ? 1 : 0;
              for (let p = 0; p < len; p++) {
                partOffsets[p] = offset;
                offset += parts[p].length + 1;
              }
            }
            const restPathString = path.slice(partOffsets[i]);
            const m = matcher.exec(restPathString);
            if (m) {
              if (!Object.hasOwn(params, name)) params[name] = m[0];
              this.#pushHandlerSets(handlerSets, child, method, node.#params, params);
              if (m[0].length === restPathString.length && child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, node.#params, params);
              for (const _ in child.#children) {
                child.#params = params;
                const componentCount = m[0].match(/\//g)?.length ?? 0;
                (curNodesQueue[componentCount] ||= []).push(child);
                break;
              }
              continue;
            }
          }
          if (matcher === true || matcher.test(part)) {
            if (!Object.hasOwn(params, name)) params[name] = part;
            if (isLast) {
              this.#pushHandlerSets(handlerSets, child, method, params, node.#params);
              if (child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, params, node.#params);
            } else {
              child.#params = params;
              tempNodes.push(child);
            }
          }
        }
      }
      const shifted = curNodesQueue.shift();
      curNodes = shifted ? tempNodes.concat(shifted) : tempNodes;
    }
    if (handlerSets[1]) handlerSets.sort((a, b) => {
      return a.score - b.score;
    });
    return [handlerSets.map(({ handler, params }) => [handler, params])];
  }
};

// node_modules/hono/dist/router/trie-router/router.js
var TrieRouter = class {
  name = "TrieRouter";
  #node = new Node3();
  add(method, path, handler) {
    for (const result of checkOptionalParameter(path) || [path]) this.#node.insert(method, result, handler);
  }
  match(method, path) {
    return this.#node.search(method, path);
  }
};

// node_modules/hono/dist/hono.js
var Hono3 = class extends Hono {
  /**
  * Creates an instance of the Hono class.
  *
  * @param options - Optional configuration options for the Hono instance.
  */
  constructor(options = {}) {
    super(options);
    this.router = options.router ?? new SmartRouter({ routers: [new RegExpRouter(), new TrieRouter()] });
  }
};

// src/auth.ts
var encoder = new TextEncoder();
var decoder = new TextDecoder();
function toBase64Url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64Url(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function fromBase64(input) {
  const binary = atob(input);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
async function hmacSha256(message, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toBase64Url(new Uint8Array(sig));
}
async function signValue(payload, secret, ttlSeconds = 60 * 60 * 24 * 30, purpose = "default") {
  const exp = Math.floor(Date.now() / 1e3) + ttlSeconds;
  const body = toBase64Url(encoder.encode(JSON.stringify({ p: purpose, v: payload, exp })));
  const sig = await hmacSha256(body, secret);
  return `${body}.${sig}`;
}
async function verifySignedValue(token, secret, expectedPurpose = "default") {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = await hmacSha256(body, secret);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const decoded = JSON.parse(decoder.decode(fromBase64Url(body)));
    if (decoded.p !== expectedPurpose || typeof decoded.v !== "string" || typeof decoded.exp !== "number") {
      return null;
    }
    if (decoded.exp < Math.floor(Date.now() / 1e3)) return null;
    return decoded.v;
  } catch {
    return null;
  }
}
async function decryptFeishuPayload(encryptedBase64, encryptKey) {
  const keyDigest = await crypto.subtle.digest("SHA-256", encoder.encode(encryptKey));
  const aesKey = await crypto.subtle.importKey(
    "raw",
    keyDigest,
    { name: "AES-CBC" },
    false,
    ["decrypt"]
  );
  const raw2 = fromBase64(encryptedBase64);
  if (raw2.length <= 16) {
    throw new Error("Encrypted payload too short");
  }
  const iv = raw2.slice(0, 16);
  const ciphertext = raw2.slice(16);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-CBC", iv }, aesKey, ciphertext);
  return decoder.decode(plainBuf);
}
async function parseFeishuBody(rawBody, encryptKey) {
  const parsed = JSON.parse(rawBody);
  if (typeof parsed.encrypt === "string") {
    if (!encryptKey) {
      throw new Error("Received encrypted Feishu payload but FEISHU_ENCRYPT_KEY is not configured");
    }
    const decrypted = await decryptFeishuPayload(parsed.encrypt, encryptKey);
    return JSON.parse(decrypted);
  }
  return parsed;
}
async function verifyFeishuSignature(headers, rawBody, encryptKey, verificationToken, maxSkewSeconds = 300) {
  if (encryptKey) {
    const sig = headers.get("X-Lark-Signature") || headers.get("x-lark-signature");
    const timestamp = headers.get("X-Lark-Request-Timestamp") || headers.get("x-lark-request-timestamp");
    const nonce = headers.get("X-Lark-Request-Nonce") || headers.get("x-lark-request-nonce");
    if (!sig || !timestamp || !nonce) {
      return false;
    }
    const tsNum = Number(timestamp);
    const nowSec = Math.floor(Date.now() / 1e3);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > maxSkewSeconds) {
      return false;
    }
    const digest = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(`${timestamp}${nonce}${encryptKey}${rawBody}`)
    );
    const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    return timingSafeEqual(sig.toLowerCase(), hex);
  }
  if (verificationToken) {
    try {
      const parsed = JSON.parse(rawBody);
      const bodyToken = parsed.token ?? parsed.header?.token;
      return typeof bodyToken === "string" && timingSafeEqual(bodyToken, verificationToken);
    } catch {
      return false;
    }
  }
  return false;
}
var requireBearerAuth = async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const expected = `Bearer ${c.env.API_TOKEN}`;
  if (!c.env.API_TOKEN || !timingSafeEqual(header, expected)) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  await next();
};

// src/services/github_dispatch.ts
async function triggerGithubWorkflow(env, workflowFile, inputs, fetchImpl) {
  const doFetch = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    throw new Error("GITHUB_TOKEN and GITHUB_REPO are required to trigger GitHub Actions");
  }
  const url = `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${workflowFile}/dispatches`;
  const resp = await doFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "ai-papers-worker"
    },
    body: JSON.stringify({
      ref: "main",
      inputs
    })
  });
  if (!resp.ok) {
    const detail = await resp.text();
    throw new Error(`GitHub dispatch failed (${resp.status}): ${detail}`);
  }
}

// src/types.ts
var ARXIV_MODERN_RE = /(?<!\d)(\d{4}\.\d{4,5})(?:v\d+)?(?=$|[^0-9A-Za-z])/;
var ARXIV_LEGACY_RE = /(?:^|\/|arxiv:)([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?(?=$|[^0-9A-Za-z])/i;
var URL_PROTO_RE = /^https?:\/\//i;
var ARXIV_HOST_RE = /^https?:\/\/(?:www\.|export\.)?arxiv\.org\//i;
function normalizeArxivId(raw2) {
  const text = raw2.trim();
  if (!text) {
    throw new Error("Empty arXiv identifier");
  }
  if (URL_PROTO_RE.test(text) && !ARXIV_HOST_RE.test(text)) {
    throw new Error(`Unsupported non-arXiv URL: ${raw2}`);
  }
  const cleaned = text.replace(/\.pdf(?:\?.*)?$/i, "").split("?")[0].split("#")[0].replace(/\/+$/, "");
  const modern = ARXIV_MODERN_RE.exec(cleaned);
  if (modern) return modern[1];
  const legacy = ARXIV_LEGACY_RE.exec(cleaned);
  if (legacy) return legacy[1];
  throw new Error(`Invalid arXiv identifier: ${raw2}`);
}
function slugifyInterestId(name) {
  const ascii = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (ascii.length >= 2) return ascii.slice(0, 40);
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `topic-${(hash >>> 0).toString(16)}`;
}
function serializeInterest(row) {
  return {
    id: row.id,
    name: row.name,
    categories: JSON.parse(row.categories_json),
    keywords: JSON.parse(row.keywords_json),
    weight: row.weight,
    status: row.status,
    source: row.source,
    updated_at: row.updated_at
  };
}
function serializeTrackedEntity(row) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    display_name: row.display_name || row.name,
    aliases: JSON.parse(row.aliases_json || "[]"),
    affiliation: row.affiliation || "",
    topics: JSON.parse(row.topics_json || "[]"),
    boost: row.boost,
    status: row.status,
    source: row.source,
    updated_at: row.updated_at
  };
}

// src/routes/candidates.ts
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function serializeCandidate(row) {
  return {
    id: row.id,
    batch_date: row.batch_date,
    arxiv_id: row.arxiv_id,
    title: row.title,
    authors: JSON.parse(row.authors_json),
    abstract: row.abstract,
    primary_topic: row.primary_topic,
    hf_upvotes: row.hf_upvotes,
    score: row.score,
    reason_zh: row.reason_zh,
    status: row.status,
    selected_by: row.selected_by,
    created_at: row.created_at
  };
}
function createCandidatesRouter(options = {}) {
  const router = new Hono3();
  const fetchImpl = options.fetchImpl;
  router.get("/", async (c) => {
    const batchDate = c.req.query("date");
    if (batchDate && !DATE_RE.test(batchDate)) {
      return c.json({ error: "Field 'date' must match YYYY-MM-DD" }, 400);
    }
    const stmt = batchDate ? c.env.DB.prepare(
      "SELECT * FROM candidates WHERE batch_date = ? ORDER BY score DESC, id ASC"
    ).bind(batchDate) : c.env.DB.prepare(
      "SELECT * FROM candidates ORDER BY batch_date DESC, score DESC LIMIT 50"
    );
    const { results } = await stmt.all();
    return c.json({ candidates: results.map(serializeCandidate) });
  });
  router.post("/ingest", async (c) => {
    const body = await c.req.json();
    if (!body.batch_date || !DATE_RE.test(body.batch_date) || !Array.isArray(body.candidates)) {
      return c.json(
        { error: "Valid 'batch_date' (YYYY-MM-DD) and 'candidates' array are required" },
        400
      );
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let upserted = 0;
    for (const item of body.candidates) {
      let arxivId;
      try {
        arxivId = normalizeArxivId(item.arxiv_id);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid arxiv_id" }, 400);
      }
      await c.env.DB.prepare(
        `INSERT INTO candidates (
           batch_date, arxiv_id, title, authors_json, abstract,
           primary_topic, hf_upvotes, score, reason_zh, status, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(batch_date, arxiv_id) DO UPDATE SET
           title = excluded.title,
           authors_json = excluded.authors_json,
           abstract = excluded.abstract,
           primary_topic = excluded.primary_topic,
           hf_upvotes = excluded.hf_upvotes,
           score = excluded.score,
           reason_zh = excluded.reason_zh`
      ).bind(
        body.batch_date,
        arxivId,
        item.title,
        JSON.stringify(item.authors ?? []),
        item.abstract ?? "",
        item.primary_topic ?? "\u5176\u4ED6",
        item.hf_upvotes ?? 0,
        item.score ?? 0,
        item.reason_zh ?? "",
        item.status ?? "pending",
        now
      ).run();
      upserted++;
    }
    return c.json({ batch_date: body.batch_date, upserted });
  });
  router.post("/select", async (c) => {
    const body = await c.req.json();
    if (!body.batch_date || !DATE_RE.test(body.batch_date)) {
      return c.json({ error: "Field 'batch_date' must match YYYY-MM-DD" }, 400);
    }
    const operator = body.operator || "api";
    let selected = 0;
    let rejected = 0;
    for (const raw2 of body.select_arxiv_ids ?? []) {
      let arxivId;
      try {
        arxivId = normalizeArxivId(raw2);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid arxiv_id" }, 400);
      }
      const res = await c.env.DB.prepare(
        "UPDATE candidates SET status = 'selected', selected_by = ? WHERE batch_date = ? AND arxiv_id = ?"
      ).bind(operator, body.batch_date, arxivId).run();
      selected += Number(res.meta.changes ?? 0);
    }
    for (const raw2 of body.reject_arxiv_ids ?? []) {
      let arxivId;
      try {
        arxivId = normalizeArxivId(raw2);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid arxiv_id" }, 400);
      }
      const res = await c.env.DB.prepare(
        "UPDATE candidates SET status = 'rejected', selected_by = ? WHERE batch_date = ? AND arxiv_id = ?"
      ).bind(operator, body.batch_date, arxivId).run();
      rejected += Number(res.meta.changes ?? 0);
    }
    let triggered = false;
    if (body.trigger_now) {
      await triggerGithubWorkflow(
        c.env,
        "daily-papers.yml",
        { date: body.batch_date, from_candidates: "true" },
        fetchImpl
      );
      triggered = true;
    }
    return c.json({ batch_date: body.batch_date, selected, rejected, triggered });
  });
  return router;
}

// src/services/card_builder.ts
function trackingUrl(workerBaseUrl, paperId) {
  return `${workerBaseUrl.replace(/\/+$/, "")}/r/${encodeURIComponent(paperId)}?src=feishu`;
}
function buildDailyCard(batchDate, papers, workerBaseUrl, siteBaseUrl) {
  const topics = Array.from(new Set(papers.map((p) => p.topic)));
  const elements = [
    {
      tag: "markdown",
      content: `\u8986\u76D6\u65B9\u5411\uFF1A${topics.map((t) => `\`${t}\``).join(" ")}  \xB7  \u5171 **${papers.length}** \u7BC7\u7CBE\u9009`
    }
  ];
  papers.forEach((paper, idx) => {
    elements.push({ tag: "hr" });
    const badgeLine = paper.highlights ? `
${paper.highlights}` : "";
    elements.push({
      tag: "markdown",
      content: `**#${idx + 1} [${paper.topic}] ${paper.title_zh}**${badgeLine}
${paper.summary_short}`
    });
    elements.push({
      tag: "column_set",
      flex_mode: "none",
      columns: [
        {
          tag: "column",
          width: "auto",
          elements: [
            {
              tag: "button",
              text: { tag: "plain_text", content: `\u{1F4D6} \u9605\u8BFB\u89E3\u8BFB (${paper.open_users})` },
              type: "primary",
              size: "small",
              behaviors: [{ type: "open_url", default_url: trackingUrl(workerBaseUrl, paper.paper_id) }]
            }
          ]
        },
        {
          tag: "column",
          width: "auto",
          elements: [
            {
              tag: "button",
              text: { tag: "plain_text", content: `\u2705 \u7CBE\u8BFB (${paper.finish_users})` },
              type: "default",
              size: "small",
              behaviors: [
                {
                  type: "callback",
                  value: {
                    type: "toggle_finish",
                    paper_id: paper.paper_id,
                    card_mode: "daily",
                    batch_date: batchDate
                  }
                }
              ]
            }
          ]
        },
        {
          tag: "column",
          width: "auto",
          elements: [
            {
              tag: "button",
              text: { tag: "plain_text", content: `\u{1F44D} \u63A8\u8350 (${paper.upvotes})` },
              type: "default",
              size: "small",
              behaviors: [
                {
                  type: "callback",
                  value: {
                    type: "toggle_upvote",
                    paper_id: paper.paper_id,
                    card_mode: "daily",
                    batch_date: batchDate
                  }
                }
              ]
            }
          ]
        }
      ]
    });
  });
  elements.push({ tag: "hr" });
  elements.push({
    tag: "column_set",
    flex_mode: "none",
    columns: [
      {
        tag: "column",
        width: "auto",
        elements: [
          {
            tag: "button",
            text: { tag: "plain_text", content: "\u{1F4CA} \u672C\u5468\u9605\u8BFB\u699C" },
            type: "default",
            size: "small",
            behaviors: [{ type: "callback", value: { type: "show_leaderboard" } }]
          }
        ]
      },
      {
        tag: "column",
        width: "auto",
        elements: [
          {
            tag: "button",
            text: { tag: "plain_text", content: "\u{1F310} \u6253\u5F00\u5B8C\u6574\u8BBA\u6587\u7AD9" },
            type: "default",
            size: "small",
            behaviors: [{ type: "open_url", default_url: siteBaseUrl }]
          }
        ]
      }
    ]
  });
  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "blue",
      title: {
        tag: "plain_text",
        content: `\u{1F4DA} \u4ECA\u65E5 AI \u8BBA\u6587\u7CBE\u9009 Top ${papers.length} \xB7 ${batchDate}`
      }
    },
    body: { elements }
  };
}
function buildSinglePaperCard(paper, workerBaseUrl, siteBaseUrl) {
  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "turquoise",
      title: {
        tag: "plain_text",
        content: `\u{1F4C4} \u8BBA\u6587\u7CBE\u9009\u89E3\u8BFB \xB7 ${paper.topic}`
      }
    },
    body: {
      elements: [
        {
          tag: "markdown",
          content: `**${paper.title_zh}**
*${paper.title}*${paper.highlights ? `
${paper.highlights}` : ""}

${paper.summary_short}

\u6765\u6E90\uFF1A${paper.submitted_by ? `\u56E2\u961F\u6210\u5458\u63A8\u8350 (${paper.submitted_by})` : "\u624B\u52A8\u63D0\u4EA4"}`
        },
        { tag: "hr" },
        {
          tag: "column_set",
          flex_mode: "none",
          columns: [
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: `\u{1F4D6} \u9605\u8BFB\u89E3\u8BFB (${paper.open_users})` },
                  type: "primary",
                  size: "small",
                  behaviors: [
                    { type: "open_url", default_url: trackingUrl(workerBaseUrl, paper.paper_id) }
                  ]
                }
              ]
            },
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: `\u2705 \u7CBE\u8BFB (${paper.finish_users})` },
                  type: "default",
                  size: "small",
                  behaviors: [
                    {
                      type: "callback",
                      value: {
                        type: "toggle_finish",
                        paper_id: paper.paper_id,
                        card_mode: "single"
                      }
                    }
                  ]
                }
              ]
            },
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: `\u{1F44D} \u63A8\u8350 (${paper.upvotes})` },
                  type: "default",
                  size: "small",
                  behaviors: [
                    {
                      type: "callback",
                      value: {
                        type: "toggle_upvote",
                        paper_id: paper.paper_id,
                        card_mode: "single"
                      }
                    }
                  ]
                }
              ]
            },
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: "\u{1F310} \u8BBA\u6587\u7AD9" },
                  type: "default",
                  size: "small",
                  behaviors: [{ type: "open_url", default_url: siteBaseUrl }]
                }
              ]
            }
          ]
        }
      ]
    }
  };
}

// src/services/feishu_api.ts
var FEISHU_BASE = "https://open.feishu.cn/open-apis";
var FeishuClient = class {
  constructor(env, fetchImpl) {
    this.env = env;
    this.fetchImpl = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }
  cachedTenantToken = null;
  fetchImpl;
  async getAppAndTenantToken() {
    const resp = await this.fetchImpl(`${FEISHU_BASE}/auth/v3/app_access_token/internal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        app_id: this.env.FEISHU_APP_ID,
        app_secret: this.env.FEISHU_APP_SECRET
      })
    });
    if (!resp.ok) {
      throw new Error(`Feishu app_access_token failed (${resp.status})`);
    }
    const data = await resp.json();
    if (data.code !== 0 || !data.app_access_token || !data.tenant_access_token) {
      throw new Error(`Feishu token error: ${data.msg || data.code}`);
    }
    this.cachedTenantToken = {
      token: data.tenant_access_token,
      expiresAt: Date.now() + Math.max((data.expire ?? 7200) - 120, 60) * 1e3
    };
    return { appToken: data.app_access_token, tenantToken: data.tenant_access_token };
  }
  async getTenantAccessToken() {
    if (this.cachedTenantToken && Date.now() < this.cachedTenantToken.expiresAt) {
      return this.cachedTenantToken.token;
    }
    const { tenantToken } = await this.getAppAndTenantToken();
    return tenantToken;
  }
  async exchangeOAuthCode(code) {
    const { appToken } = await this.getAppAndTenantToken();
    const resp = await this.fetchImpl(`${FEISHU_BASE}/authen/v1/oidc/access_token`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${appToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ grant_type: "authorization_code", code })
    });
    if (!resp.ok) {
      throw new Error(`Feishu OAuth code exchange failed (${resp.status})`);
    }
    const data = await resp.json();
    if (data.code !== 0 || !data.data?.access_token) {
      throw new Error(`Feishu OAuth exchange error: ${data.msg || data.code}`);
    }
    return data.data.access_token;
  }
  async getUserInfo(userAccessToken) {
    const resp = await this.fetchImpl(`${FEISHU_BASE}/authen/v1/user_info`, {
      headers: { Authorization: `Bearer ${userAccessToken}` }
    });
    if (!resp.ok) {
      throw new Error(`Feishu user_info failed (${resp.status})`);
    }
    const data = await resp.json();
    if (data.code !== 0 || !data.data?.open_id) {
      throw new Error(`Feishu user_info error: ${data.msg || data.code}`);
    }
    return {
      open_id: data.data.open_id,
      name: data.data.name || data.data.open_id,
      avatar_url: data.data.avatar_url
    };
  }
  async getContactUser(openId) {
    try {
      const token = await this.getTenantAccessToken();
      const resp = await this.fetchImpl(
        `${FEISHU_BASE}/contact/v3/users/${encodeURIComponent(openId)}?user_id_type=open_id`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data.code !== 0 || !data.data?.user?.name) return null;
      return {
        open_id: openId,
        name: data.data.user.name,
        avatar_url: data.data.user.avatar?.avatar_72
      };
    } catch {
      return null;
    }
  }
  async sendCardMessage(chatId, card) {
    const token = await this.getTenantAccessToken();
    const resp = await this.fetchImpl(`${FEISHU_BASE}/im/v1/messages?receive_id_type=chat_id`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        receive_id: chatId,
        msg_type: "interactive",
        content: JSON.stringify(card)
      })
    });
    if (!resp.ok) {
      throw new Error(`Feishu sendCardMessage failed (${resp.status}): ${await resp.text()}`);
    }
    const data = await resp.json();
    if (data.code !== 0) {
      throw new Error(`Feishu sendCardMessage error: ${data.msg || data.code}`);
    }
    return data.data?.message_id ?? "";
  }
  async replyMessage(messageId, content, msgType = "text") {
    const token = await this.getTenantAccessToken();
    const resp = await this.fetchImpl(`${FEISHU_BASE}/im/v1/messages/${messageId}/reply`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        msg_type: msgType,
        content: JSON.stringify(content)
      })
    });
    if (!resp.ok) {
      throw new Error(`Feishu replyMessage failed (${resp.status}): ${await resp.text()}`);
    }
  }
  async bitableRequest(path, init = {}, maxRetries = 3) {
    const token = await this.getTenantAccessToken();
    let attempt = 0;
    while (true) {
      const resp = await this.fetchImpl(`${FEISHU_BASE}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...init.headers || {}
        }
      });
      if (resp.status === 429 && attempt < maxRetries) {
        attempt++;
        const delayMs = Math.min(50 * 2 ** (attempt - 1), 1e3);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      if (!resp.ok) {
        throw new Error(`Feishu bitable API failed (${resp.status}): ${await resp.text()}`);
      }
      const data = await resp.json();
      if (data.code !== 0) {
        throw new Error(`Feishu bitable error (${data.code}): ${data.msg || ""}`);
      }
      return data.data;
    }
  }
};

// src/services/leaderboard.ts
function periodStartIso(period) {
  if (period === "all") return null;
  const days = period === "week" ? 7 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1e3).toISOString();
}
async function getLeaderboard(db, period = "week", hotLimit = 5) {
  const since = periodStartIso(period);
  const timeClause = since ? "AND r.first_at >= ?" : "";
  const userSql = `
    SELECT
      r.open_id AS open_id,
      COALESCE(u.name, r.open_id) AS name,
      SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END) AS open_papers,
      SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END) AS finish_papers,
      SUM(CASE WHEN r.event_type = 'upvote' THEN 1 ELSE 0 END) AS upvotes
    FROM read_events r
    LEFT JOIN users u ON u.open_id = r.open_id
    WHERE r.open_id != 'anonymous' ${timeClause}
    GROUP BY r.open_id
    ORDER BY (SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END) * 2 + SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END)) DESC,
             open_papers DESC
    LIMIT 10
  `;
  const userStmt = db.prepare(userSql);
  const { results: userRows } = await (since ? userStmt.bind(since) : userStmt).all();
  const users = userRows.map((row) => {
    const openPapers = Number(row.open_papers ?? 0);
    const finishPapers = Number(row.finish_papers ?? 0);
    const upvotes = Number(row.upvotes ?? 0);
    return {
      open_id: row.open_id,
      name: row.name,
      open_papers: openPapers,
      finish_papers: finishPapers,
      upvotes,
      score: finishPapers * 2 + openPapers
    };
  });
  const safeHotLimit = Math.min(Math.max(Math.trunc(hotLimit), 1), 50);
  const hotSql = `
    SELECT
      p.paper_id,
      p.title_zh,
      p.topic,
      p.site_url,
      p.summary_short,
      SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END) AS open_users,
      SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END) AS finish_users,
      SUM(CASE WHEN r.event_type = 'upvote' THEN 1 ELSE 0 END) AS upvotes
    FROM papers p
    JOIN read_events r ON r.paper_id = p.paper_id
    WHERE 1 = 1 ${timeClause}
    GROUP BY p.paper_id
    ORDER BY open_users DESC, finish_users DESC, upvotes DESC
    LIMIT ?
  `;
  const hotStmt = db.prepare(hotSql);
  const { results: hotRows } = await (since ? hotStmt.bind(since, safeHotLimit) : hotStmt.bind(safeHotLimit)).all();
  const hot_papers = hotRows.map((r) => ({
    ...r,
    open_users: Number(r.open_users ?? 0),
    finish_users: Number(r.finish_users ?? 0),
    upvotes: Number(r.upvotes ?? 0)
  }));
  return { period, since, users, hot_papers };
}
async function getUserStats(db, openId) {
  const userRow = await db.prepare("SELECT name FROM users WHERE open_id = ?").bind(openId).first();
  const counts = await db.prepare(
    `SELECT
         COALESCE(SUM(CASE WHEN event_type = 'open' THEN 1 ELSE 0 END), 0) AS open_papers,
         COALESCE(SUM(CASE WHEN event_type = 'finish' THEN 1 ELSE 0 END), 0) AS finish_papers,
         COALESCE(SUM(CASE WHEN event_type = 'upvote' THEN 1 ELSE 0 END), 0) AS upvotes
       FROM read_events
       WHERE open_id = ?`
  ).bind(openId).first();
  const fav = await db.prepare(
    `SELECT p.topic, COUNT(*) AS cnt
       FROM read_events r
       JOIN papers p ON p.paper_id = r.paper_id
       WHERE r.open_id = ? AND r.event_type IN ('open', 'finish')
       GROUP BY p.topic
       ORDER BY cnt DESC
       LIMIT 1`
  ).bind(openId).first();
  const { results: recent } = await db.prepare(
    `SELECT p.paper_id, p.title_zh, p.topic, p.site_url, MAX(r.last_at) AS last_at
       FROM read_events r
       JOIN papers p ON p.paper_id = r.paper_id
       WHERE r.open_id = ?
       GROUP BY p.paper_id
       ORDER BY last_at DESC
       LIMIT 10`
  ).bind(openId).all();
  return {
    open_id: openId,
    name: userRow?.name ?? openId,
    open_papers: Number(counts?.open_papers ?? 0),
    finish_papers: Number(counts?.finish_papers ?? 0),
    upvotes: Number(counts?.upvotes ?? 0),
    favorite_topic: fav?.topic ?? "\u6682\u65E0",
    recent_papers: recent
  };
}
function buildWeeklyLeaderboardCard(data, suggestedInterests, siteBaseUrl) {
  const rankLines = data.users.length ? data.users.map(
    (u, idx) => `${idx + 1}. **${u.name}** \u2014 \u6D4F\u89C8 ${u.open_papers} \u7BC7 | \u7CBE\u8BFB ${u.finish_papers} \u7BC7\uFF08\u79EF\u5206 ${u.score}\uFF09`
  ).join("\n") : "\u672C\u5468\u6682\u65E0\u4E2A\u4EBA\u9605\u8BFB\u8BB0\u5F55\uFF0C\u70B9\u51FB\u8BBA\u6587\u94FE\u63A5\u5373\u53EF\u81EA\u52A8\u7EDF\u8BA1\uFF01";
  const hotLines = data.hot_papers.length ? data.hot_papers.map(
    (p, idx) => `${idx + 1}. [${p.topic}] [${p.title_zh}](${p.site_url}) \u2014 ${p.open_users} \u4EBA\u6D4F\u89C8 / ${p.finish_users} \u4EBA\u7CBE\u8BFB`
  ).join("\n") : "\u6682\u65E0\u70ED\u95E8\u8BBA\u6587\u6570\u636E\u3002";
  const elements = [
    {
      tag: "markdown",
      content: `**\u{1F3C6} \u4E2A\u4EBA\u9605\u8BFB\u699C Top 10**
${rankLines}`
    },
    { tag: "hr" },
    {
      tag: "markdown",
      content: `**\u{1F525} \u6700\u53D7\u6B22\u8FCE\u8BBA\u6587 Top 5**
${hotLines}`
    }
  ];
  if (suggestedInterests.length > 0) {
    elements.push({ tag: "hr" });
    elements.push({
      tag: "markdown",
      content: "**\u{1F331} \u81EA\u52A8\u53D1\u73B0\u7684\u6F5C\u529B\u7814\u7A76\u65B9\u5411\uFF08\u70B9\u51FB\u4E00\u952E\u542F\u7528\uFF09**"
    });
    for (const topic of suggestedInterests.slice(0, 3)) {
      elements.push({
        tag: "column_set",
        flex_mode: "none",
        columns: [
          {
            tag: "column",
            width: "weighted",
            weight: 3,
            elements: [
              {
                tag: "markdown",
                content: `**${topic.name}**\uFF08\u5173\u952E\u8BCD\uFF1A${topic.keywords.slice(0, 5).join(", ")}\uFF09`
              }
            ]
          },
          {
            tag: "column",
            width: "weighted",
            weight: 1,
            elements: [
              {
                tag: "button",
                text: { tag: "plain_text", content: "\u2795 \u542F\u7528\u65B9\u5411" },
                type: "primary",
                size: "small",
                behaviors: [
                  {
                    type: "callback",
                    value: { type: "approve_interest", interest_id: topic.id }
                  }
                ]
              }
            ]
          }
        ]
      });
    }
  }
  elements.push({ tag: "hr" });
  elements.push({
    tag: "button",
    text: { tag: "plain_text", content: "\u{1F310} \u6253\u5F00\u8BBA\u6587\u9605\u8BFB\u7AD9" },
    type: "default",
    behaviors: [{ type: "open_url", default_url: siteBaseUrl }]
  });
  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "indigo",
      title: {
        tag: "plain_text",
        content: `\u{1F4CA} AI \u8BBA\u6587\u9605\u8BFB\u699C\uFF08${data.period === "week" ? "\u672C\u5468" : data.period === "month" ? "\u672C\u6708" : "\u603B\u699C"}\uFF09`
      }
    },
    body: { elements }
  };
}

// src/routes/papers.ts
async function submitPaperRequest(db, env, payload, fetchImpl) {
  const arxivId = normalizeArxivId(payload.arxiv_url_or_id);
  const existing = await db.prepare("SELECT paper_id FROM papers WHERE arxiv_id = ?").bind(arxivId).first();
  if (existing) {
    return {
      accepted: false,
      arxiv_id: arxivId,
      status: "already_published",
      paper_id: existing.paper_id
    };
  }
  await triggerGithubWorkflow(
    env,
    "submit-paper.yml",
    {
      arxiv_id: arxivId,
      topic: payload.topic ?? "",
      submitted_by: payload.submitted_by ?? "api",
      push_feishu: payload.push_feishu === false ? "false" : "true"
    },
    fetchImpl
  );
  return {
    accepted: true,
    arxiv_id: arxivId,
    status: "queued"
  };
}
async function queryPaperByIdWithStats(db, paperId) {
  const row = await db.prepare(
    `SELECT
         p.*,
         COALESCE(SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END), 0) AS open_users,
         COALESCE(SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END), 0) AS finish_users,
         COALESCE(SUM(CASE WHEN r.event_type = 'upvote' THEN 1 ELSE 0 END), 0) AS upvotes
       FROM papers p
       LEFT JOIN read_events r ON r.paper_id = p.paper_id
       WHERE p.paper_id = ?
       GROUP BY p.paper_id`
  ).bind(paperId).first();
  if (!row) return null;
  return {
    ...row,
    open_users: Number(row.open_users ?? 0),
    finish_users: Number(row.finish_users ?? 0),
    upvotes: Number(row.upvotes ?? 0)
  };
}
async function queryPapersWithStats(db, filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.date) {
    clauses.push("p.published_date = ?");
    params.push(filters.date);
  }
  if (filters.topic) {
    clauses.push("p.topic = ?");
    params.push(filters.topic);
  }
  if (filters.source_type) {
    clauses.push("p.source_type = ?");
    params.push(filters.source_type);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rawLimit = Number.isFinite(filters.limit) ? Number(filters.limit) : 50;
  const rawOffset = Number.isFinite(filters.offset) ? Number(filters.offset) : 0;
  const limit = Math.min(Math.max(Math.trunc(rawLimit), 1), 200);
  const offset = Math.max(Math.trunc(rawOffset), 0);
  const sql = `
    SELECT
      p.*,
      COALESCE(SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END), 0) AS open_users,
      COALESCE(SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END), 0) AS finish_users,
      COALESCE(SUM(CASE WHEN r.event_type = 'upvote' THEN 1 ELSE 0 END), 0) AS upvotes
    FROM papers p
    LEFT JOIN read_events r ON r.paper_id = p.paper_id
    ${where}
    GROUP BY p.paper_id
    ORDER BY p.published_date DESC, p.paper_id ASC
    LIMIT ? OFFSET ?
  `;
  const { results } = await db.prepare(sql).bind(...params, limit, offset).all();
  return results.map((r) => ({
    ...r,
    open_users: Number(r.open_users ?? 0),
    finish_users: Number(r.finish_users ?? 0),
    upvotes: Number(r.upvotes ?? 0)
  }));
}
function createPapersRouter(options = {}) {
  const router = new Hono3();
  const fetchImpl = options.fetchImpl;
  router.get("/", async (c) => {
    const date = c.req.query("date");
    const topic = c.req.query("topic");
    const sourceType = c.req.query("source_type");
    const limitParam = c.req.query("limit");
    const offsetParam = c.req.query("offset");
    const limit = limitParam !== void 0 ? Number(limitParam) : 50;
    const offset = offsetParam !== void 0 ? Number(offsetParam) : 0;
    if (!Number.isFinite(limit) || !Number.isFinite(offset)) {
      return c.json({ error: "Query parameters 'limit' and 'offset' must be numbers" }, 400);
    }
    const papers = await queryPapersWithStats(c.env.DB, {
      date,
      topic,
      source_type: sourceType,
      limit,
      offset
    });
    return c.json({ papers });
  });
  router.post("/ingest", async (c) => {
    const body = await c.req.json();
    if (!Array.isArray(body.papers)) {
      return c.json({ error: "Field 'papers' array is required" }, 400);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let upserted = 0;
    for (const p of body.papers) {
      let arxivId;
      try {
        arxivId = normalizeArxivId(p.arxiv_id);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid arxiv_id" }, 400);
      }
      await c.env.DB.prepare(
        `INSERT INTO papers (
           paper_id, arxiv_id, title, title_zh, topic, published_date,
           site_url, arxiv_url, summary_short, highlights, source_type, submitted_by,
           feishu_message_id, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(arxiv_id) DO UPDATE SET
           title = excluded.title,
           title_zh = excluded.title_zh,
           topic = excluded.topic,
           site_url = excluded.site_url,
           summary_short = excluded.summary_short,
           highlights = excluded.highlights,
           feishu_message_id = COALESCE(excluded.feishu_message_id, papers.feishu_message_id)`
      ).bind(
        p.paper_id,
        arxivId,
        p.title,
        p.title_zh ?? p.title,
        p.topic ?? "\u5176\u4ED6",
        p.published_date ?? now.slice(0, 10),
        p.site_url ?? "",
        p.arxiv_url ?? `https://arxiv.org/abs/${arxivId}`,
        p.summary_short ?? "",
        p.highlights ?? "",
        p.source_type ?? "auto",
        p.submitted_by ?? null,
        p.feishu_message_id ?? null,
        now
      ).run();
      await c.env.DB.prepare(
        "UPDATE candidates SET status = 'published' WHERE arxiv_id = ? AND batch_date = ?"
      ).bind(arxivId, p.published_date ?? now.slice(0, 10)).run();
      upserted++;
    }
    return c.json({ upserted });
  });
  router.post("/submit", async (c) => {
    const body = await c.req.json();
    if (!body.arxiv_url_or_id) {
      return c.json({ error: "Field 'arxiv_url_or_id' is required" }, 400);
    }
    try {
      const result = await submitPaperRequest(
        c.env.DB,
        c.env,
        {
          arxiv_url_or_id: body.arxiv_url_or_id,
          topic: body.topic,
          submitted_by: body.submitted_by,
          push_feishu: body.push_feishu
        },
        fetchImpl
      );
      return c.json(result, result.accepted ? 202 : 200);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid request";
      return c.json({ error: message }, 400);
    }
  });
  return router;
}

// src/routes/feishu_card.ts
async function toggleReadEvent(db, paperId, openId, eventType) {
  const del = await db.prepare(
    "DELETE FROM read_events WHERE paper_id = ? AND open_id = ? AND event_type = ?"
  ).bind(paperId, openId, eventType).run();
  if (Number(del.meta.changes ?? 0) > 0) {
    return false;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await db.prepare(
    `INSERT OR IGNORE INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at)
       VALUES (?, ?, ?, 'feishu', 1, ?, ?)`
  ).bind(paperId, openId, eventType, now, now).run();
  return true;
}
function createFeishuCardRouter(options = {}) {
  const router = new Hono3();
  const fetchImpl = options.fetchImpl;
  router.post("/", async (c) => {
    const rawBody = await c.req.text();
    const valid = await verifyFeishuSignature(
      c.req.raw.headers,
      rawBody,
      c.env.FEISHU_ENCRYPT_KEY,
      c.env.FEISHU_VERIFICATION_TOKEN
    );
    if (!valid) {
      return c.json({ error: "Invalid Feishu signature" }, 401);
    }
    let body;
    try {
      body = await parseFeishuBody(rawBody, c.env.FEISHU_ENCRYPT_KEY);
    } catch {
      return c.json({ error: "Invalid encrypted payload" }, 400);
    }
    if (body.type === "url_verification" && body.challenge) {
      return c.json({ challenge: body.challenge });
    }
    const openId = body.event?.operator?.open_id || body.open_id || "unknown";
    const value = body.event?.action?.value || body.action?.value || {};
    const actionType = value.type;
    if (actionType === "toggle_finish" || actionType === "toggle_upvote") {
      const paperId = value.paper_id;
      if (!paperId) {
        return c.json({ toast: { type: "error", content: "\u7F3A\u5C11\u8BBA\u6587 ID" } });
      }
      const eventType = actionType === "toggle_finish" ? "finish" : "upvote";
      const added = await toggleReadEvent(c.env.DB, paperId, openId, eventType);
      const toastMsg = eventType === "finish" ? added ? "\u2705 \u5DF2\u6807\u8BB0\u7CBE\u8BFB" : "\u5DF2\u53D6\u6D88\u7CBE\u8BFB\u6807\u8BB0" : added ? "\u{1F44D} \u5DF2\u63A8\u8350\u8BE5\u8BBA\u6587" : "\u5DF2\u53D6\u6D88\u63A8\u8350";
      let updatedCard;
      if (value.card_mode === "daily" && value.batch_date) {
        const papers = await queryPapersWithStats(c.env.DB, {
          date: value.batch_date,
          source_type: "auto",
          limit: 20
        });
        updatedCard = buildDailyCard(
          value.batch_date,
          papers,
          c.env.WORKER_BASE_URL,
          c.env.SITE_BASE_URL
        );
      } else if (value.card_mode === "single") {
        const paper = await queryPaperByIdWithStats(c.env.DB, paperId);
        if (paper) {
          updatedCard = buildSinglePaperCard(paper, c.env.WORKER_BASE_URL, c.env.SITE_BASE_URL);
        }
      }
      return c.json({
        toast: { type: "success", content: toastMsg },
        ...updatedCard ? { card: { type: "raw", data: updatedCard } } : {}
      });
    }
    if (actionType === "approve_interest" && value.interest_id) {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      await c.env.DB.prepare("UPDATE interests SET status = 'active', updated_at = ? WHERE id = ?").bind(now, value.interest_id).run();
      return c.json({
        toast: { type: "success", content: `\u5DF2\u542F\u7528\u7814\u7A76\u65B9\u5411\uFF1A${value.interest_id}` }
      });
    }
    if (actionType === "select_candidate" && value.batch_date && value.arxiv_id) {
      const cur = await c.env.DB.prepare(
        "SELECT status FROM candidates WHERE batch_date = ? AND arxiv_id = ?"
      ).bind(value.batch_date, value.arxiv_id).first();
      const nextStatus = cur?.status === "selected" ? "pending" : "selected";
      await c.env.DB.prepare(
        "UPDATE candidates SET status = ?, selected_by = ? WHERE batch_date = ? AND arxiv_id = ?"
      ).bind(nextStatus, openId, value.batch_date, value.arxiv_id).run();
      return c.json({
        toast: {
          type: "success",
          content: nextStatus === "selected" ? "\u5DF2\u52A0\u5165\u7CBE\u9009\u5217\u8868" : "\u5DF2\u53D6\u6D88\u9009\u4E2D"
        }
      });
    }
    if (actionType === "show_leaderboard") {
      const lb = await getLeaderboard(c.env.DB, "week");
      const { results: suggestedRows } = await c.env.DB.prepare(
        "SELECT * FROM interests WHERE status = 'suggested'"
      ).all();
      const card = buildWeeklyLeaderboardCard(
        lb,
        suggestedRows.map(serializeInterest),
        c.env.SITE_BASE_URL
      );
      const targetChat = body.event?.context?.open_chat_id || c.env.FEISHU_CHAT_ID;
      if (targetChat && c.env.FEISHU_APP_ID && c.env.FEISHU_APP_SECRET) {
        const feishu = new FeishuClient(c.env, fetchImpl);
        const sendTask = feishu.sendCardMessage(targetChat, card).catch(() => {
        });
        try {
          c.executionCtx.waitUntil(sendTask);
        } catch {
          await sendTask;
        }
      }
      const topSummary = lb.users.length ? `\u672C\u5468\u699C\u9996\uFF1A${lb.users[0].name}\uFF08\u6D4F\u89C8 ${lb.users[0].open_papers} / \u7CBE\u8BFB ${lb.users[0].finish_papers}\uFF09\uFF0C\u5B8C\u6574\u699C\u5355\u5DF2\u53D1\u9001\u81F3\u7FA4\u804A` : "\u672C\u5468\u6682\u65E0\u9605\u8BFB\u8BB0\u5F55\uFF0C\u5B8C\u6574\u699C\u5355\u5DF2\u53D1\u9001\u81F3\u7FA4\u804A";
      return c.json({
        toast: { type: "info", content: topSummary }
      });
    }
    return c.json({ toast: { type: "info", content: "\u64CD\u4F5C\u5DF2\u6536\u5230" } });
  });
  return router;
}

// src/intel/types.ts
function safeJsonParse(raw2, fallback) {
  if (!raw2) return fallback;
  try {
    return JSON.parse(raw2);
  } catch {
    return fallback;
  }
}
function slugifySourceId(name, prefix = "src") {
  const ascii = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (ascii.length >= 3) return ascii.slice(0, 48);
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}-${(hash >>> 0).toString(16)}`;
}
function serializeIntelSource(row) {
  return {
    id: row.id,
    category_group: row.category_group,
    name: row.name,
    adapter: row.adapter,
    runtime: row.runtime,
    channel: row.channel,
    default_category: row.default_category,
    region: row.region || "\u5168\u7403",
    target: row.target,
    rules: safeJsonParse(row.rules_json, {}),
    topics: safeJsonParse(row.topics_json, []),
    weight: row.weight,
    status: row.status,
    source_origin: row.source_origin,
    etag: row.etag,
    last_cursor: row.last_cursor,
    last_ok_at: row.last_ok_at,
    last_error: row.last_error,
    health_status: row.health_status,
    consecutive_failures: row.consecutive_failures,
    updated_at: row.updated_at
  };
}
function serializeIntelItem(row) {
  return {
    id: row.id,
    url_hash: row.url_hash,
    category: row.category,
    sub_type: row.sub_type,
    title_raw: row.title_raw,
    title_zh: row.title_zh,
    summary_zh: row.summary_zh,
    takeaway_zh: row.takeaway_zh,
    primary_url: row.primary_url,
    archive_md_path: row.archive_md_path,
    source_id: row.source_id,
    channel: row.channel,
    region: row.region || "\u5168\u7403",
    scope: row.scope === "frontier" ? "frontier" : "core",
    author_or_org: row.author_or_org,
    published_at: row.published_at,
    funder: row.funder,
    funding_amount: row.funding_amount,
    deadline_at: row.deadline_at,
    eligibility: row.eligibility,
    tracking_status: row.tracking_status,
    topics: safeJsonParse(row.topics_json, []),
    entities: safeJsonParse(row.entities_json, []),
    related_paper_ids: safeJsonParse(row.related_paper_ids_json, []),
    sources: safeJsonParse(row.sources_json, []),
    metrics: safeJsonParse(row.metrics_json, {}),
    score: row.score,
    feishu_notified: Boolean(row.feishu_notified),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// src/intel/repo_items.ts
async function checkSeenUrlHashes(db, hashes) {
  const unique = [...new Set(hashes.map((h) => h.trim()).filter(Boolean))].slice(0, 500);
  if (unique.length === 0) return {};
  const existing = {};
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    const placeholders = chunk.map(() => "?").join(",");
    const { results } = await db.prepare(`SELECT url_hash, item_id FROM intel_seen_urls WHERE url_hash IN (${placeholders})`).bind(...chunk).all();
    for (const row of results) {
      existing[row.url_hash] = row.item_id;
    }
  }
  return existing;
}
function makeItemId(publishedAt, urlHash) {
  const day = (publishedAt || (/* @__PURE__ */ new Date()).toISOString()).slice(0, 10).replace(/-/g, "");
  return `intel_${day}_${urlHash.slice(0, 8)}`;
}
async function ingestIntelItems(db, items) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  let inserted = 0;
  let merged = 0;
  let droppedRecorded = 0;
  const newHighGrants = [];
  for (const item of items) {
    if (!item.url_hash) continue;
    if (item.dropped_only) {
      await db.prepare(
        "INSERT OR IGNORE INTO intel_seen_urls (url_hash, item_id, source_id, seen_at) VALUES (?, '__dropped__', ?, ?)"
      ).bind(item.url_hash, item.source_id || "unknown", now).run();
      droppedRecorded += 1;
      continue;
    }
    if (item.merge_into_item_id) {
      const targetRow = await db.prepare("SELECT * FROM intel_items WHERE id = ?").bind(item.merge_into_item_id).first();
      if (targetRow) {
        const sources = safeJsonParse(targetRow.sources_json, []);
        if (!sources.some((s) => s.url === item.primary_url)) {
          sources.push({
            source_id: item.source_id,
            name: item.source_name || item.author_or_org || item.source_id,
            url: item.primary_url,
            channel: item.channel,
            published_at: item.published_at
          });
        }
        const mergedScore = Math.max(targetRow.score, item.score ?? 0);
        await db.prepare(
          "UPDATE intel_items SET sources_json = ?, score = ?, updated_at = ? WHERE id = ?"
        ).bind(JSON.stringify(sources), mergedScore, now, targetRow.id).run();
        await db.prepare(
          "INSERT OR IGNORE INTO intel_seen_urls (url_hash, item_id, source_id, seen_at) VALUES (?, ?, ?, ?)"
        ).bind(item.url_hash, targetRow.id, item.source_id, now).run();
        merged += 1;
        continue;
      }
    }
    const existingByHash = await db.prepare("SELECT id FROM intel_items WHERE url_hash = ?").bind(item.url_hash).first();
    const itemId = existingByHash?.id || item.id || makeItemId(item.published_at, item.url_hash);
    const defaultSources = item.sources && item.sources.length > 0 ? item.sources : [
      {
        source_id: item.source_id,
        name: item.source_name || item.author_or_org || item.source_id,
        url: item.primary_url,
        channel: item.channel,
        published_at: item.published_at
      }
    ];
    await db.prepare(
      `INSERT INTO intel_items (
           id, url_hash, category, sub_type, title_raw, title_zh, summary_zh, takeaway_zh,
           primary_url, archive_md_path, source_id, channel, region, scope, author_or_org, published_at,
           funder, funding_amount, deadline_at, eligibility,
           topics_json, entities_json, related_paper_ids_json, sources_json, metrics_json,
           score, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(url_hash) DO UPDATE SET
           title_zh = excluded.title_zh,
           summary_zh = excluded.summary_zh,
           takeaway_zh = excluded.takeaway_zh,
           region = excluded.region,
           scope = excluded.scope,
           archive_md_path = COALESCE(excluded.archive_md_path, intel_items.archive_md_path),
           funder = COALESCE(excluded.funder, intel_items.funder),
           funding_amount = COALESCE(excluded.funding_amount, intel_items.funding_amount),
           deadline_at = COALESCE(excluded.deadline_at, intel_items.deadline_at),
           eligibility = COALESCE(excluded.eligibility, intel_items.eligibility),
           topics_json = excluded.topics_json,
           entities_json = excluded.entities_json,
           related_paper_ids_json = excluded.related_paper_ids_json,
           metrics_json = excluded.metrics_json,
           score = MAX(intel_items.score, excluded.score),
           updated_at = excluded.updated_at`
    ).bind(
      itemId,
      item.url_hash,
      item.category,
      item.sub_type || "",
      item.title_raw,
      item.title_zh,
      item.summary_zh,
      item.takeaway_zh || "",
      item.primary_url,
      item.archive_md_path ?? null,
      item.source_id,
      item.channel,
      item.region || "\u5168\u7403",
      item.scope || "core",
      item.author_or_org || "",
      item.published_at,
      item.funder ?? null,
      item.funding_amount ?? null,
      item.deadline_at ?? null,
      item.eligibility ?? null,
      JSON.stringify(item.topics ?? []),
      JSON.stringify(item.entities ?? []),
      JSON.stringify((item.related_paper_ids ?? []).slice(0, 5)),
      JSON.stringify(defaultSources),
      JSON.stringify(item.metrics ?? {}),
      item.score ?? 0,
      now,
      now
    ).run();
    await db.prepare(
      "INSERT OR IGNORE INTO intel_seen_urls (url_hash, item_id, source_id, seen_at) VALUES (?, ?, ?, ?)"
    ).bind(item.url_hash, itemId, item.source_id, now).run();
    if (!existingByHash) {
      inserted += 1;
      if (item.category === "grant" && (item.score ?? 0) >= 8) {
        const saved = await db.prepare("SELECT * FROM intel_items WHERE id = ?").bind(itemId).first();
        if (saved && !saved.feishu_notified) {
          newHighGrants.push(serializeIntelItem(saved));
        }
      }
    } else {
      merged += 1;
    }
  }
  return { inserted, merged, dropped_recorded: droppedRecorded, new_high_grants: newHighGrants };
}
async function listIntelItems(db, filter = {}) {
  const clauses = [];
  const binds = [];
  if (filter.category) {
    clauses.push("category = ?");
    binds.push(filter.category);
  }
  if (filter.channel) {
    clauses.push("channel = ?");
    binds.push(filter.channel);
  }
  if (filter.tracking_status) {
    clauses.push("tracking_status = ?");
    binds.push(filter.tracking_status);
  }
  if (filter.topic) {
    clauses.push("topics_json LIKE ?");
    binds.push(`%${filter.topic}%`);
  }
  if (filter.q) {
    clauses.push("(title_zh LIKE ? OR summary_zh LIKE ? OR funder LIKE ?)");
    const kw = `%${filter.q}%`;
    binds.push(kw, kw, kw);
  }
  if (filter.open_only) {
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    clauses.push("(deadline_at IS NULL OR deadline_at >= ?)");
    binds.push(today);
  }
  if (filter.days && filter.days > 0) {
    const cutoff = new Date(Date.now() - filter.days * 864e5).toISOString();
    clauses.push("published_at >= ?");
    binds.push(cutoff);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const orderBy = filter.category === "grant" || filter.category === "deadline" ? "ORDER BY CASE WHEN deadline_at IS NULL THEN 1 ELSE 0 END ASC, deadline_at ASC, score DESC" : "ORDER BY published_at DESC, score DESC";
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  const offset = Math.max(filter.offset ?? 0, 0);
  const { results } = await db.prepare(`SELECT * FROM intel_items ${where} ${orderBy} LIMIT ? OFFSET ?`).bind(...binds, limit, offset).all();
  return results.map(serializeIntelItem);
}
async function patchIntelItem(db, id, patch) {
  const updates = [];
  const binds = [];
  if (patch.tracking_status !== void 0) {
    updates.push("tracking_status = ?");
    binds.push(patch.tracking_status);
  }
  if (patch.deadline_at !== void 0) {
    updates.push("deadline_at = ?");
    binds.push(patch.deadline_at);
  }
  if (patch.score !== void 0) {
    updates.push("score = ?");
    binds.push(patch.score);
  }
  if (patch.topics !== void 0) {
    updates.push("topics_json = ?");
    binds.push(JSON.stringify(patch.topics));
  }
  if (patch.feishu_notified !== void 0) {
    updates.push("feishu_notified = ?");
    binds.push(patch.feishu_notified ? 1 : 0);
  }
  if (updates.length === 0) {
    const cur = await db.prepare("SELECT * FROM intel_items WHERE id = ?").bind(id).first();
    return cur ? serializeIntelItem(cur) : null;
  }
  updates.push("updated_at = ?");
  binds.push((/* @__PURE__ */ new Date()).toISOString(), id);
  await db.prepare(`UPDATE intel_items SET ${updates.join(", ")} WHERE id = ?`).bind(...binds).run();
  const row = await db.prepare("SELECT * FROM intel_items WHERE id = ?").bind(id).first();
  return row ? serializeIntelItem(row) : null;
}
async function deleteIntelItem(db, id) {
  const res = await db.prepare("DELETE FROM intel_items WHERE id = ?").bind(id).run();
  return Number(res.meta.changes ?? 0) > 0;
}
async function purgeAllIntelItems(db, clearSeen = false) {
  const res = await db.prepare("DELETE FROM intel_items").run();
  if (clearSeen) {
    await db.prepare("DELETE FROM intel_seen_urls").run();
  }
  return Number(res.meta.changes ?? 0);
}

// src/intel/feishu_intel_card.ts
function formatDaysLeft(deadlineAt) {
  if (!deadlineAt) return "\u5E38\u5E74/\u672A\u6CE8\u660E";
  const diff = Math.ceil((Date.parse(deadlineAt) - Date.now()) / 864e5);
  if (diff < 0) return `\u5DF2\u622A\u6B62(${deadlineAt})`;
  if (diff <= 14) return `\u{1F525} \u5269 ${diff} \u5929 (${deadlineAt})`;
  return `\u5269 ${diff} \u5929 (${deadlineAt})`;
}
function buildGrantsCard(grants, siteBaseUrl, title = "\u{1F4B0} \u79D1\u7814\u9879\u76EE\u7533\u62A5\u96F7\u8FBE\uFF08\u5F00\u653E\u4E2D\uFF09") {
  const base = siteBaseUrl.replace(/\/+$/, "");
  const lines = grants.length > 0 ? grants.slice(0, 10).map((g, idx) => {
    const funder = g.funder ? `[${g.funder}] ` : "";
    const amount = g.funding_amount ? ` \xB7 \u7ECF\u8D39: ${g.funding_amount}` : "";
    const ddl = formatDaysLeft(g.deadline_at);
    const takeaway = g.takeaway_zh ? `
   \u{1F4A1} ${g.takeaway_zh}` : "";
    return `**${idx + 1}. ${funder}[${g.title_zh}](${g.primary_url})**
   \u23F0 ${ddl}${amount}${takeaway}`;
  }) : ["\u5F53\u524D\u6682\u65E0\u672A\u622A\u6B62\u7684\u9AD8\u5339\u914D\u516C\u5F00\u7533\u62A5\u9879\u76EE\u3002"];
  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "wathet",
      title: { tag: "plain_text", content: title }
    },
    body: {
      elements: [
        { tag: "markdown", content: lines.join("\n\n") },
        ...base ? [
          { tag: "hr" },
          {
            tag: "markdown",
            content: `\u{1F310} [\u6253\u5F00\u79D1\u7814\u60C5\u62A5\u6001\u52BF\u603B\u53F0](${base}/monitor/) \xB7 \u{1F4B0} [\u9879\u76EE\u7533\u62A5\u5168\u8868](${base}/grants/)`
          }
        ] : []
      ]
    }
  };
}
function buildIntelBriefCard(items, topicFilter, siteBaseUrl) {
  const base = siteBaseUrl.replace(/\/+$/, "");
  const headerText = topicFilter ? `\u{1F4E1} \u79D1\u7814\u60C5\u62A5\u7B80\u62A5 \xB7 \u65B9\u5411\u300C${topicFilter}\u300D` : "\u{1F4E1} \u79D1\u7814\u60C5\u62A5\u7F51 \xB7 \u8FD1 3 \u65E5\u7CBE\u9009\u98CE\u5411\u4E0E\u9700\u6C42";
  const catIcon = {
    grant: "\u{1F4B0}",
    demand: "\u{1F3DB}\uFE0F",
    policy: "\u{1F6E1}\uFE0F",
    trend: "\u{1F4E1}",
    deadline: "\u23F0"
  };
  const lines = items.length > 0 ? items.slice(0, 10).map((it, idx) => {
    const icon = catIcon[it.category] || "\u{1F4CC}";
    const topics = it.topics.length > 0 ? ` \`${it.topics.slice(0, 2).join(" / ")}\`` : "";
    const srcCnt = it.sources.length > 1 ? `\uFF08${it.sources.length}\u4E2A\u4FE1\u6E90\uFF09` : "";
    return `**${idx + 1}. ${icon} [${it.title_zh}](${it.primary_url})**${topics}${srcCnt}
   ${it.takeaway_zh || it.summary_zh.slice(0, 120)}`;
  }) : ["\u8FD1 3 \u5929\u6682\u65E0\u5339\u914D\u8BE5\u6761\u4EF6\u7684\u65B0\u589E\u9AD8\u5206\u60C5\u62A5\u3002"];
  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "indigo",
      title: { tag: "plain_text", content: headerText }
    },
    body: {
      elements: [
        { tag: "markdown", content: lines.join("\n\n") },
        ...base ? [
          { tag: "hr" },
          {
            tag: "markdown",
            content: `\u{1F310} [\u8FDB\u5165\u60C5\u62A5\u6001\u52BF\u603B\u53F0](${base}/monitor/) \xB7 \u{1F4C4} [\u8FD4\u56DE AI Papers Daily](${base}/)`
          }
        ] : []
      ]
    }
  };
}
async function notifyHighPriorityGrants(db, env, grants, fetchImpl) {
  if (!env.FEISHU_CHAT_ID || !env.FEISHU_APP_ID || grants.length === 0) return;
  const feishu = new FeishuClient(env, fetchImpl);
  const card = buildGrantsCard(
    grants,
    env.SITE_BASE_URL,
    `\u{1F6A8} \u53D1\u73B0 ${grants.length} \u9879\u9AD8\u5339\u914D\u516C\u5F00\u79D1\u7814\u7533\u62A5\u6307\u5357`
  );
  await feishu.sendCardMessage(env.FEISHU_CHAT_ID, card);
  for (const g of grants) {
    await patchIntelItem(db, g.id, { feishu_notified: true });
  }
}
async function handleIntelBotCommand(cmd, messageId, db, env, feishu) {
  if (cmd === "/grants" || cmd.startsWith("/grants ")) {
    const topic = cmd.slice(7).trim();
    const grants = await listIntelItems(db, {
      category: "grant",
      topic: topic || void 0,
      open_only: true,
      limit: 10
    });
    const card = buildGrantsCard(
      grants,
      env.SITE_BASE_URL,
      topic ? `\u{1F4B0} \u53EF\u7533\u62A5\u9879\u76EE \xB7 ${topic}` : "\u{1F4B0} \u79D1\u7814\u9879\u76EE\u7533\u62A5\u96F7\u8FBE\uFF08\u5F00\u653E\u4E2D\uFF09"
    );
    await feishu.replyMessage(messageId, card, "interactive");
    return true;
  }
  if (cmd === "/intel" || cmd.startsWith("/intel ")) {
    const topic = cmd.slice(6).trim();
    const items = await listIntelItems(db, {
      topic: topic || void 0,
      days: 3,
      limit: 10
    });
    const card = buildIntelBriefCard(items, topic, env.SITE_BASE_URL);
    await feishu.replyMessage(messageId, card, "interactive");
    return true;
  }
  return false;
}

// src/routes/feishu_event.ts
function stripMentions(raw2) {
  return raw2.replace(/@_user_\d+/g, "").replace(/@\S+/g, (m) => m.startsWith("@bot") ? "" : m).trim();
}
function createFeishuEventRouter(options = {}) {
  const router = new Hono3();
  const fetchImpl = options.fetchImpl;
  router.post("/", async (c) => {
    const rawBody = await c.req.text();
    const valid = await verifyFeishuSignature(
      c.req.raw.headers,
      rawBody,
      c.env.FEISHU_ENCRYPT_KEY,
      c.env.FEISHU_VERIFICATION_TOKEN
    );
    if (!valid) {
      return c.json({ error: "Invalid Feishu signature" }, 401);
    }
    let body;
    try {
      body = await parseFeishuBody(rawBody, c.env.FEISHU_ENCRYPT_KEY);
    } catch {
      return c.json({ error: "Invalid encrypted payload" }, 400);
    }
    if (body.type === "url_verification" && body.challenge) {
      return c.json({ challenge: body.challenge });
    }
    const eventId = body.header?.event_id;
    if (eventId) {
      const ins = await c.env.DB.prepare(
        "INSERT OR IGNORE INTO processed_events (event_id, processed_at) VALUES (?, ?)"
      ).bind(eventId, (/* @__PURE__ */ new Date()).toISOString()).run();
      if (Number(ins.meta.changes ?? 0) === 0) {
        return c.json({ ok: true, duplicate: true });
      }
    }
    if (body.header?.event_type !== "im.message.receive_v1") {
      return c.json({ ok: true });
    }
    const messageId = body.event?.message?.message_id;
    const senderId = body.event?.sender?.sender_id?.open_id || "unknown";
    if (!messageId) return c.json({ ok: true });
    let rawText = "";
    try {
      const contentObj = JSON.parse(body.event?.message?.content || "{}");
      rawText = contentObj.text || "";
    } catch {
      rawText = "";
    }
    const cmd = stripMentions(rawText);
    const feishu = new FeishuClient(c.env, fetchImpl);
    const handleCommand = async () => {
      if (await handleIntelBotCommand(cmd, messageId, c.env.DB, c.env, feishu)) {
        return;
      }
      if (cmd.startsWith("/add ")) {
        const target = cmd.slice(5).trim();
        try {
          const res = await submitPaperRequest(
            c.env.DB,
            c.env,
            { arxiv_url_or_id: target, submitted_by: senderId, push_feishu: true },
            fetchImpl
          );
          const text = res.accepted ? `\u2705 \u5DF2\u5C06\u8BBA\u6587 ${res.arxiv_id} \u52A0\u5165\u89E3\u8BFB\u961F\u5217\uFF0C\u7EA6 2~3 \u5206\u949F\u540E\u53D1\u5E03\u5E76\u63A8\u9001\u5230\u7FA4\u3002` : `\u2139\uFE0F \u8BBA\u6587 ${res.arxiv_id} \u5DF2\u53D1\u5E03\u8FC7\uFF08${res.paper_id}\uFF09\uFF0C\u65E0\u9700\u91CD\u590D\u63D0\u4EA4\u3002`;
          await feishu.replyMessage(messageId, { text }, "text");
        } catch (err) {
          const msg = err instanceof Error ? err.message : "\u63D0\u4EA4\u5931\u8D25";
          await feishu.replyMessage(messageId, { text: `\u274C \u65E0\u6CD5\u63D0\u4EA4\u8BBA\u6587\uFF1A${msg}` }, "text");
        }
        return;
      }
      if (cmd === "/topics") {
        const { results } = await c.env.DB.prepare(
          "SELECT * FROM interests WHERE status IN ('active', 'suggested') ORDER BY status ASC, weight DESC"
        ).all();
        const lines = results.map((r) => {
          const dto = serializeInterest(r);
          const badge = dto.status === "active" ? "\u2705" : "\u{1F331}(\u5F85\u786E\u8BA4)";
          return `${badge} ${dto.name} [${dto.id}] \u2014 \u6743\u91CD ${dto.weight} | \u5173\u952E\u8BCD\uFF1A${dto.keywords.slice(0, 5).join(", ")}`;
        });
        await feishu.replyMessage(
          messageId,
          { text: lines.length ? `\u5F53\u524D\u7814\u7A76\u65B9\u5411\uFF1A
${lines.join("\n")}` : "\u6682\u65E0\u7814\u7A76\u65B9\u5411\u3002" },
          "text"
        );
        return;
      }
      if (cmd.startsWith("/topic add ")) {
        const parts = cmd.slice("/topic add ".length).split("|").map((s) => s.trim()).filter(Boolean);
        const name = parts[0];
        if (!name) {
          await feishu.replyMessage(
            messageId,
            { text: "\u7528\u6CD5\uFF1A/topic add \u65B9\u5411\u540D\u79F0 | \u5173\u952E\u8BCD1,\u5173\u952E\u8BCD2 [| cs.AI,cs.CL]" },
            "text"
          );
          return;
        }
        const keywords = parts[1] ? parts[1].split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [name];
        const categories = parts[2] ? parts[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean) : ["cs.AI", "cs.CL"];
        const id = slugifyInterestId(name);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        await c.env.DB.prepare(
          `INSERT INTO interests (id, name, categories_json, keywords_json, weight, status, source, updated_at)
           VALUES (?, ?, ?, ?, 1.0, 'active', 'manual', ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             categories_json = excluded.categories_json,
             keywords_json = excluded.keywords_json,
             status = 'active',
             updated_at = excluded.updated_at`
        ).bind(id, name, JSON.stringify(categories), JSON.stringify(keywords), now).run();
        await feishu.replyMessage(
          messageId,
          { text: `\u2705 \u5DF2\u65B0\u589E\u5E76\u542F\u7528\u7814\u7A76\u65B9\u5411\u300C${name}\u300D\uFF08id: ${id}\uFF0C\u5206\u7C7B: ${categories.join(",")}\uFF09\u3002` },
          "text"
        );
        return;
      }
      if (cmd === "/authors" || cmd === "/watchlist" || cmd.startsWith("/authors ") || cmd.startsWith("/watchlist ")) {
        const filterQuery = cmd.includes(" ") ? cmd.slice(cmd.indexOf(" ") + 1).trim() : "";
        const { results } = await c.env.DB.prepare(
          "SELECT * FROM tracked_entities WHERE status = 'active' ORDER BY kind ASC, boost DESC, name ASC"
        ).all();
        const items = results.map(serializeTrackedEntity);
        const authors = items.filter((i) => i.kind === "author");
        const orgs = items.filter((i) => i.kind === "affiliation");
        if (filterQuery) {
          const needle = filterQuery.toLowerCase();
          const matchedAuthors = authors.filter(
            (a) => a.name.toLowerCase().includes(needle) || a.display_name.toLowerCase().includes(needle) || a.affiliation.toLowerCase().includes(needle) || a.topics.some((t) => t.toLowerCase().includes(needle))
          );
          const matchedOrgs = orgs.filter(
            (o) => o.name.toLowerCase().includes(needle) || o.display_name.toLowerCase().includes(needle) || o.topics.some((t) => t.toLowerCase().includes(needle))
          );
          const sections2 = [];
          if (matchedAuthors.length) {
            const shown = matchedAuthors.slice(0, 50);
            const overflow = matchedAuthors.length > shown.length ? `
\u2026 \u53E6\u6709 ${matchedAuthors.length - shown.length} \u4F4D\uFF0C\u53EF\u5728\u98DE\u4E66\u591A\u7EF4\u8868\u683C\u300C\u6309\u9886\u57DF\u5C55\u5F00\u300D\u89C6\u56FE\u67E5\u770B` : "";
            sections2.push(
              `\u{1F31F} \u5339\u914D\u300C${filterQuery}\u300D\u7684\u5173\u6CE8\u5B66\u8005 (${matchedAuthors.length} \u4F4D)\uFF1A
` + shown.map((a) => `\u2022 ${a.display_name} (${a.name})`).join("\n") + overflow
            );
          }
          if (matchedOrgs.length) {
            sections2.push(
              `\u{1F3DB}\uFE0F \u5339\u914D\u300C${filterQuery}\u300D\u7684\u5173\u6CE8\u673A\u6784 (${matchedOrgs.length} \u5BB6)\uFF1A
` + matchedOrgs.map((o) => `\u2022 ${o.display_name} (${o.name})`).join("\n")
            );
          }
          await feishu.replyMessage(
            messageId,
            { text: sections2.length ? sections2.join("\n\n") : `\u672A\u627E\u5230\u4E0E\u300C${filterQuery}\u300D\u76F8\u5173\u7684\u5173\u6CE8\u5B66\u8005\u6216\u673A\u6784\u3002` },
            "text"
          );
          return;
        }
        const sections = [];
        if (items.length <= 25) {
          if (authors.length) {
            sections.push(
              `\u{1F31F} \u5173\u6CE8\u5B66\u8005 (${authors.length} \u4F4D)\uFF1A
` + authors.map((a) => {
                const tag = a.topics.length ? ` \xB7 \u9886\u57DF: ${a.topics.join("/")}` : "";
                return `\u2022 ${a.display_name} (${a.name})${tag}`;
              }).join("\n")
            );
          }
          if (orgs.length) {
            sections.push(
              `\u{1F3DB}\uFE0F \u5173\u6CE8\u673A\u6784/\u5B9E\u9A8C\u5BA4 (${orgs.length} \u5BB6)\uFF1A
` + orgs.map((o) => {
                const tag = o.topics.length ? ` \xB7 \u9886\u57DF: ${o.topics.join("/")}` : "";
                return `\u2022 ${o.display_name} (${o.name})${tag}`;
              }).join("\n")
            );
          }
        } else {
          const topicCounts = /* @__PURE__ */ new Map();
          for (const a of authors) {
            for (const t of a.topics) {
              topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1);
            }
          }
          const summaryLines = Array.from(topicCounts.entries()).sort((a, b) => b[1] - a[1]).map(([topic, count]) => `\u2022 ${topic}\uFF1A${count} \u4F4D\u5B66\u8005`);
          sections.push(
            `\u{1F31F} \u5173\u6CE8\u5B66\u8005\u5171 ${authors.length} \u4F4D \xB7 \u{1F3DB}\uFE0F \u5173\u6CE8\u673A\u6784\u5171 ${orgs.length} \u5BB6

\u5404\u9886\u57DF\u8986\u76D6\u5B66\u8005\u6570\uFF1A
${summaryLines.join("\n")}

\u{1F4A1} \u67E5\u770B\u5177\u4F53\u9886\u57DF\u540D\u5355\uFF1A/authors <\u9886\u57DF\u5173\u952E\u8BCD>\uFF08\u5982 /authors Agent \u5B89\u5168\uFF09` + (c.env.FEISHU_BITABLE_APP_TOKEN ? `
\u{1F4CA} \u5B8C\u6574\u540D\u5355\u8BF7\u89C1\u98DE\u4E66\u591A\u7EF4\u8868\u683C\uFF1Ahttps://qcnvww7sz0ni.feishu.cn/base/${c.env.FEISHU_BITABLE_APP_TOKEN}` : "")
          );
        }
        await feishu.replyMessage(
          messageId,
          { text: sections.length ? sections.join("\n\n") : "\u6682\u65E0\u5173\u6CE8\u5B66\u8005\u6216\u673A\u6784\u3002" },
          "text"
        );
        return;
      }
      if (cmd.startsWith("/author add ")) {
        const parts = cmd.slice("/author add ".length).split("|").map((s) => s.trim()).filter(Boolean);
        const name = parts[0];
        if (!name) {
          await feishu.replyMessage(
            messageId,
            { text: "\u7528\u6CD5\uFF1A/author add \u82F1\u6587\u7F72\u540D | \u4E2D\u6587\u540D(\u673A\u6784) [| \u6240\u5C5E\u9886\u57DF1,\u6240\u5C5E\u9886\u57DF2]" },
            "text"
          );
          return;
        }
        const displayName = parts[1] || name;
        const topics = parts[2] ? parts[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [];
        const id = `author-${slugifyInterestId(name)}`;
        const now = (/* @__PURE__ */ new Date()).toISOString();
        await c.env.DB.prepare(
          `INSERT INTO tracked_entities (
             id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
           ) VALUES (?, 'author', ?, ?, '[]', '', ?, 2.5, 'active', 'manual', ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             display_name = excluded.display_name,
             topics_json = excluded.topics_json,
             status = 'active',
             updated_at = excluded.updated_at`
        ).bind(id, name, displayName, JSON.stringify(topics), now).run();
        const topicNote = topics.length ? `\uFF0C\u6240\u5C5E\u9886\u57DF: ${topics.join("\u3001")}` : "";
        await feishu.replyMessage(
          messageId,
          { text: `\u2705 \u5DF2\u52A0\u5165\u5173\u6CE8\u5B66\u8005\uFF1A${displayName}\uFF08arXiv \u7F72\u540D: ${name}${topicNote}\uFF0C\u52A0\u6743 +2.5\uFF09\u3002` },
          "text"
        );
        return;
      }
      if (cmd.startsWith("/author rm ")) {
        const key = cmd.slice("/author rm ".length).trim();
        const idGuess = key.startsWith("author-") ? key : `author-${slugifyInterestId(key)}`;
        const res = await c.env.DB.prepare(
          "UPDATE tracked_entities SET status = 'disabled', updated_at = ? WHERE kind = 'author' AND (id = ? OR LOWER(name) = LOWER(?))"
        ).bind((/* @__PURE__ */ new Date()).toISOString(), idGuess, key).run();
        const text = res.meta.changes ? `\u2705 \u5DF2\u53D6\u6D88\u5173\u6CE8\u5B66\u8005\uFF1A${key}` : `\u26A0\uFE0F \u672A\u627E\u5230\u5BF9\u5E94\u5173\u6CE8\u5B66\u8005\uFF1A${key}`;
        await feishu.replyMessage(messageId, { text }, "text");
        return;
      }
      if (cmd.startsWith("/org add ")) {
        const parts = cmd.slice("/org add ".length).split("|").map((s) => s.trim()).filter(Boolean);
        const name = parts[0];
        if (!name) {
          await feishu.replyMessage(
            messageId,
            { text: "\u7528\u6CD5\uFF1A/org add \u673A\u6784\u82F1\u6587\u540D | \u4E2D\u6587\u7B80\u79F0 [| \u6240\u5C5E\u9886\u57DF1,\u6240\u5C5E\u9886\u57DF2]" },
            "text"
          );
          return;
        }
        const displayName = parts[1] || name;
        const topics = parts[2] ? parts[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [];
        const id = `org-${slugifyInterestId(name)}`;
        const now = (/* @__PURE__ */ new Date()).toISOString();
        await c.env.DB.prepare(
          `INSERT INTO tracked_entities (
             id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
           ) VALUES (?, 'affiliation', ?, ?, '[]', ?, ?, 1.2, 'active', 'manual', ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             display_name = excluded.display_name,
             topics_json = excluded.topics_json,
             status = 'active',
             updated_at = excluded.updated_at`
        ).bind(id, name, displayName, displayName, JSON.stringify(topics), now).run();
        const topicNote = topics.length ? `\uFF0C\u6240\u5C5E\u9886\u57DF: ${topics.join("\u3001")}` : "";
        await feishu.replyMessage(
          messageId,
          { text: `\u2705 \u5DF2\u52A0\u5165\u5173\u6CE8\u673A\u6784/\u5B9E\u9A8C\u5BA4\uFF1A${displayName}\uFF08\u5339\u914D\u8BCD: ${name}${topicNote}\uFF0C\u52A0\u6743 +1.2\uFF09\u3002` },
          "text"
        );
        return;
      }
      if (cmd.startsWith("/org rm ")) {
        const key = cmd.slice("/org rm ".length).trim();
        const idGuess = key.startsWith("org-") ? key : `org-${slugifyInterestId(key)}`;
        const res = await c.env.DB.prepare(
          "UPDATE tracked_entities SET status = 'disabled', updated_at = ? WHERE kind = 'affiliation' AND (id = ? OR LOWER(name) = LOWER(?))"
        ).bind((/* @__PURE__ */ new Date()).toISOString(), idGuess, key).run();
        const text = res.meta.changes ? `\u2705 \u5DF2\u53D6\u6D88\u5173\u6CE8\u673A\u6784\uFF1A${key}` : `\u26A0\uFE0F \u672A\u627E\u5230\u5BF9\u5E94\u5173\u6CE8\u673A\u6784\uFF1A${key}`;
        await feishu.replyMessage(messageId, { text }, "text");
        return;
      }
      if (cmd === "/rank") {
        const lb = await getLeaderboard(c.env.DB, "week");
        const { results: suggested } = await c.env.DB.prepare(
          "SELECT * FROM interests WHERE status = 'suggested'"
        ).all();
        const card = buildWeeklyLeaderboardCard(
          lb,
          suggested.map(serializeInterest),
          c.env.SITE_BASE_URL
        );
        await feishu.replyMessage(messageId, card, "interactive");
        return;
      }
      if (cmd === "/me") {
        const stats = await getUserStats(c.env.DB, senderId);
        const recent = stats.recent_papers.slice(0, 5).map((p, i) => `${i + 1}. [${p.topic}] ${p.title_zh}`).join("\n");
        const text = [
          `\u{1F4D6} ${stats.name} \u7684\u9605\u8BFB\u7EDF\u8BA1\uFF1A`,
          `\u2022 \u7D2F\u8BA1\u6D4F\u89C8\uFF1A${stats.open_papers} \u7BC7 | \u7CBE\u8BFB\u6253\u5361\uFF1A${stats.finish_papers} \u7BC7 | \u63A8\u8350\uFF1A${stats.upvotes} \u7BC7`,
          `\u2022 \u6700\u5E38\u5173\u6CE8\u65B9\u5411\uFF1A${stats.favorite_topic}`,
          recent ? `
\u6700\u8FD1\u9605\u8BFB\uFF1A
${recent}` : ""
        ].filter(Boolean).join("\n");
        await feishu.replyMessage(messageId, { text }, "text");
        return;
      }
      await feishu.replyMessage(
        messageId,
        {
          text: "\u53EF\u7528\u6307\u4EE4\uFF1A\n\u2022 /add <arxiv\u94FE\u63A5\u6216ID>\n\u2022 /topics\n\u2022 /topic add <\u540D\u79F0> | <\u5173\u952E\u8BCD> [| cs.AI]\n\u2022 /authors [\u9886\u57DF\u5173\u952E\u8BCD]\uFF08\u67E5\u770B\u5173\u6CE8\u5B66\u8005\u4E0E\u673A\u6784\uFF09\n\u2022 /author add <\u82F1\u6587\u7F72\u540D> | <\u4E2D\u6587\u540D(\u673A\u6784)> [| \u6240\u5C5E\u9886\u57DF1,\u6240\u5C5E\u9886\u57DF2]\n\u2022 /author rm <\u82F1\u6587\u7F72\u540D\u6216ID>\n\u2022 /org add <\u673A\u6784\u82F1\u6587\u540D> | <\u4E2D\u6587\u540D> [| \u6240\u5C5E\u9886\u57DF1,\u6240\u5C5E\u9886\u57DF2]\n\u2022 /rank\n\u2022 /me"
        },
        "text"
      );
    };
    const task = handleCommand();
    try {
      c.executionCtx.waitUntil(task);
    } catch {
      await task;
    }
    return c.json({ ok: true });
  });
  return router;
}

// src/routes/interests.ts
var VALID_STATUSES = /* @__PURE__ */ new Set(["active", "suggested", "disabled"]);
var VALID_SOURCES = /* @__PURE__ */ new Set(["preset", "manual", "auto"]);
function createInterestsRouter() {
  const router = new Hono3();
  router.get("/", async (c) => {
    const status = c.req.query("status");
    const source = c.req.query("source");
    const clauses = [];
    const params = [];
    if (status) {
      clauses.push("status = ?");
      params.push(status);
    }
    if (source) {
      clauses.push("source = ?");
      params.push(source);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const stmt = c.env.DB.prepare(
      `SELECT * FROM interests ${where} ORDER BY weight DESC, name ASC`
    );
    const { results } = await (params.length ? stmt.bind(...params) : stmt).all();
    return c.json({ interests: results.map(serializeInterest) });
  });
  router.post("/", async (c) => {
    const body = await c.req.json();
    const name = body.name?.trim();
    if (!name) {
      return c.json({ error: "Field 'name' is required" }, 400);
    }
    const id = body.id?.trim() || slugifyInterestId(name);
    const categories = Array.isArray(body.categories) ? body.categories.map(String) : ["cs.AI"];
    const keywords = Array.isArray(body.keywords) ? body.keywords.map(String) : [];
    const weight = typeof body.weight === "number" ? body.weight : 1;
    const status = body.status && VALID_STATUSES.has(body.status) ? body.status : "active";
    const source = body.source && VALID_SOURCES.has(body.source) ? body.source : "manual";
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO interests (id, name, categories_json, keywords_json, weight, status, source, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         categories_json = excluded.categories_json,
         keywords_json = excluded.keywords_json,
         weight = excluded.weight,
         status = excluded.status,
         source = excluded.source,
         updated_at = excluded.updated_at`
    ).bind(
      id,
      name,
      JSON.stringify(categories),
      JSON.stringify(keywords),
      weight,
      status,
      source,
      updatedAt
    ).run();
    const row = await c.env.DB.prepare("SELECT * FROM interests WHERE id = ?").bind(id).first();
    return c.json({ interest: serializeInterest(row) }, 201);
  });
  router.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await c.env.DB.prepare("SELECT * FROM interests WHERE id = ?").bind(id).first();
    if (!existing) {
      return c.json({ error: "Interest not found" }, 404);
    }
    const body = await c.req.json();
    const name = body.name?.trim() || existing.name;
    const categoriesJson = Array.isArray(body.categories) ? JSON.stringify(body.categories.map(String)) : existing.categories_json;
    const keywordsJson = Array.isArray(body.keywords) ? JSON.stringify(body.keywords.map(String)) : existing.keywords_json;
    const weight = typeof body.weight === "number" ? body.weight : existing.weight;
    const status = body.status && VALID_STATUSES.has(body.status) ? body.status : existing.status;
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await c.env.DB.prepare(
      `UPDATE interests
       SET name = ?, categories_json = ?, keywords_json = ?, weight = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).bind(name, categoriesJson, keywordsJson, weight, status, updatedAt, id).run();
    const updated = await c.env.DB.prepare("SELECT * FROM interests WHERE id = ?").bind(id).first();
    return c.json({ interest: serializeInterest(updated) });
  });
  router.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const res = await c.env.DB.prepare("DELETE FROM interests WHERE id = ?").bind(id).run();
    if (!res.meta.changes) {
      return c.json({ error: "Interest not found" }, 404);
    }
    return c.json({ deleted: true, id });
  });
  return router;
}

// src/routes/redirect.ts
var FEISHU_UA_RE = /Lark|Feishu/i;
var COOKIE_NAME = "fs_uid";
var COOKIE_PURPOSE = "fs_uid_cookie";
var STATE_PURPOSE = "feishu_oauth_state";
var COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  const result = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      result[k] = decodeURIComponent(v);
    } catch {
    }
  }
  return result;
}
async function recordOpenEvent(db, paperId, openId, source) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await db.prepare(
    `INSERT INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at)
       VALUES (?, ?, 'open', ?, 1, ?, ?)
       ON CONFLICT(paper_id, open_id, event_type) DO UPDATE SET
         hit_count = read_events.hit_count + 1,
         last_at = excluded.last_at`
  ).bind(paperId, openId, source, now, now).run();
}
async function safeRecordOpenEvent(db, paperId, openId, source) {
  try {
    await recordOpenEvent(db, paperId, openId, source);
  } catch {
  }
}
function fallbackUrlForMissingPaper(paperId) {
  const idx = paperId.indexOf("_");
  if (idx === -1) return null;
  const tail = paperId.slice(idx + 1);
  try {
    const arxivId = normalizeArxivId(tail);
    return `https://arxiv.org/abs/${arxivId}`;
  } catch {
    return null;
  }
}
function createRedirectRouter(options = {}) {
  const router = new Hono3();
  const fetchImpl = options.fetchImpl;
  router.get("/r/:paper_id", async (c) => {
    const paperId = c.req.param("paper_id");
    const src = c.req.query("src") || "web";
    const noAuth = c.req.query("no_auth") === "1";
    const paper = await c.env.DB.prepare("SELECT * FROM papers WHERE paper_id = ?").bind(paperId).first();
    if (!paper) {
      const fallback = fallbackUrlForMissingPaper(paperId);
      if (fallback) return c.redirect(fallback, 302);
      return c.text("Paper not found", 404);
    }
    const cookies = parseCookies(c.req.header("Cookie"));
    const rawUidCookie = cookies[COOKIE_NAME];
    const openId = rawUidCookie ? await verifySignedValue(rawUidCookie, c.env.COOKIE_SECRET, COOKIE_PURPOSE) : null;
    if (openId) {
      const writePromise = safeRecordOpenEvent(c.env.DB, paperId, openId, src);
      try {
        c.executionCtx.waitUntil(writePromise);
      } catch {
        await writePromise;
      }
      return c.redirect(paper.site_url, 302);
    }
    const ua = c.req.header("User-Agent") || "";
    if (!noAuth && FEISHU_UA_RE.test(ua) && c.env.FEISHU_APP_ID) {
      const state = await signValue(
        JSON.stringify({ paper_id: paperId, src }),
        c.env.COOKIE_SECRET,
        600,
        STATE_PURPOSE
      );
      const redirectUri = `${c.env.WORKER_BASE_URL.replace(/\/+$/, "")}/oauth/callback`;
      const authUrl = new URL("https://open.feishu.cn/open-apis/authen/v1/authorize");
      authUrl.searchParams.set("app_id", c.env.FEISHU_APP_ID);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("state", state);
      return c.redirect(authUrl.toString(), 302);
    }
    await safeRecordOpenEvent(c.env.DB, paperId, "anonymous", src);
    return c.redirect(paper.site_url, 302);
  });
  router.get("/oauth/callback", async (c) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    const oauthError = c.req.query("error");
    if (!state) {
      return c.redirect(c.env.SITE_BASE_URL || "/", 302);
    }
    const rawState = await verifySignedValue(state, c.env.COOKIE_SECRET, STATE_PURPOSE);
    if (!rawState) {
      return c.redirect(c.env.SITE_BASE_URL || "/", 302);
    }
    let parsed;
    try {
      parsed = JSON.parse(rawState);
    } catch {
      return c.redirect(c.env.SITE_BASE_URL || "/", 302);
    }
    if (!parsed.paper_id) {
      return c.redirect(c.env.SITE_BASE_URL || "/", 302);
    }
    const src = parsed.src || "feishu";
    const paper = await c.env.DB.prepare("SELECT * FROM papers WHERE paper_id = ?").bind(parsed.paper_id).first();
    const targetUrl = paper?.site_url || fallbackUrlForMissingPaper(parsed.paper_id) || c.env.SITE_BASE_URL || "/";
    if (oauthError || !code) {
      await safeRecordOpenEvent(c.env.DB, parsed.paper_id, "anonymous", src);
      return c.redirect(targetUrl, 302);
    }
    try {
      const feishu = new FeishuClient(c.env, fetchImpl);
      const userAccessToken = await feishu.exchangeOAuthCode(code);
      const profile = await feishu.getUserInfo(userAccessToken);
      const now = (/* @__PURE__ */ new Date()).toISOString();
      await c.env.DB.prepare(
        `INSERT INTO users (open_id, name, avatar_url, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(open_id) DO UPDATE SET
           name = excluded.name,
           avatar_url = COALESCE(excluded.avatar_url, users.avatar_url),
           updated_at = excluded.updated_at`
      ).bind(profile.open_id, profile.name, profile.avatar_url ?? null, now).run();
      await safeRecordOpenEvent(c.env.DB, parsed.paper_id, profile.open_id, src);
      const signedCookie = await signValue(
        profile.open_id,
        c.env.COOKIE_SECRET,
        COOKIE_MAX_AGE,
        COOKIE_PURPOSE
      );
      c.header(
        "Set-Cookie",
        `${COOKIE_NAME}=${encodeURIComponent(signedCookie)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`
      );
      return c.redirect(targetUrl, 302);
    } catch {
      await safeRecordOpenEvent(c.env.DB, parsed.paper_id, "anonymous", src);
      return c.redirect(targetUrl, 302);
    }
  });
  return router;
}

// src/routes/stats.ts
function createStatsRouter() {
  const router = new Hono3();
  router.get("/leaderboard", async (c) => {
    const raw2 = c.req.query("period") || "week";
    const period = raw2 === "month" || raw2 === "all" || raw2 === "week" ? raw2 : "week";
    const hotLimitParam = c.req.query("hot_limit");
    const hotLimit = hotLimitParam !== void 0 ? Number(hotLimitParam) : 5;
    if (!Number.isFinite(hotLimit)) {
      return c.json({ error: "Query parameter 'hot_limit' must be a number" }, 400);
    }
    const data = await getLeaderboard(c.env.DB, period, hotLimit);
    return c.json(data);
  });
  router.get("/user/:open_id", async (c) => {
    const openId = c.req.param("open_id");
    const data = await getUserStats(c.env.DB, openId);
    return c.json(data);
  });
  return router;
}

// src/routes/watchlist.ts
var VALID_KINDS = /* @__PURE__ */ new Set(["author", "affiliation"]);
var VALID_STATUSES2 = /* @__PURE__ */ new Set(["active", "disabled"]);
var VALID_SOURCES2 = /* @__PURE__ */ new Set(["preset", "manual"]);
function createWatchlistRouter() {
  const router = new Hono3();
  router.get("/", async (c) => {
    const kind = c.req.query("kind");
    const status = c.req.query("status");
    const topic = c.req.query("topic")?.trim();
    const clauses = [];
    const params = [];
    if (kind) {
      clauses.push("kind = ?");
      params.push(kind);
    }
    if (status) {
      clauses.push("status = ?");
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const stmt = c.env.DB.prepare(
      `SELECT * FROM tracked_entities ${where} ORDER BY kind ASC, boost DESC, name ASC`
    );
    const { results } = await (params.length ? stmt.bind(...params) : stmt).all();
    let items = results.map(serializeTrackedEntity);
    if (topic) {
      const needle = topic.toLowerCase();
      items = items.filter(
        (item) => item.topics.some((t) => t.toLowerCase() === needle)
      );
    }
    return c.json({ items });
  });
  router.post("/", async (c) => {
    const body = await c.req.json();
    const kind = body.kind && VALID_KINDS.has(body.kind) ? body.kind : "author";
    const name = body.name?.trim();
    if (!name) {
      return c.json({ error: "Field 'name' is required" }, 400);
    }
    const prefix = kind === "affiliation" ? "org" : "author";
    const id = body.id?.trim() || `${prefix}-${slugifyInterestId(name)}`;
    const displayName = body.display_name?.trim() || name;
    const aliases = Array.isArray(body.aliases) ? body.aliases.map((a) => String(a).trim()).filter(Boolean) : [];
    const affiliation = body.affiliation?.trim() || "";
    const topics = Array.isArray(body.topics) ? body.topics.map((t) => String(t).trim()).filter(Boolean) : [];
    const defaultBoost = kind === "affiliation" ? 1.2 : 2.5;
    const boost = typeof body.boost === "number" ? body.boost : defaultBoost;
    const status = body.status && VALID_STATUSES2.has(body.status) ? body.status : "active";
    const source = body.source && VALID_SOURCES2.has(body.source) ? body.source : "manual";
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO tracked_entities (
         id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind,
         name = excluded.name,
         display_name = excluded.display_name,
         aliases_json = excluded.aliases_json,
         affiliation = excluded.affiliation,
         topics_json = excluded.topics_json,
         boost = excluded.boost,
         status = excluded.status,
         source = excluded.source,
         updated_at = excluded.updated_at`
    ).bind(
      id,
      kind,
      name,
      displayName,
      JSON.stringify(aliases),
      affiliation,
      JSON.stringify(topics),
      boost,
      status,
      source,
      updatedAt
    ).run();
    const row = await c.env.DB.prepare("SELECT * FROM tracked_entities WHERE id = ?").bind(id).first();
    return c.json({ item: serializeTrackedEntity(row) }, 201);
  });
  router.post("/batch", async (c) => {
    const body = await c.req.json();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return c.json({ error: "Field 'items' must be a non-empty array" }, 400);
    }
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    const stmts = [];
    const upsertedIds = [];
    for (const item of rawItems) {
      const name = item.name?.trim();
      if (!name) continue;
      const kind = item.kind && VALID_KINDS.has(item.kind) ? item.kind : "author";
      const prefix = kind === "affiliation" ? "org" : "author";
      const id = item.id?.trim() || `${prefix}-${slugifyInterestId(name)}`;
      const displayName = item.display_name?.trim() || name;
      const aliases = Array.isArray(item.aliases) ? item.aliases.map((a) => String(a).trim()).filter(Boolean) : [];
      const affiliation = item.affiliation?.trim() || "";
      const topics = Array.isArray(item.topics) ? item.topics.map((t) => String(t).trim()).filter(Boolean) : [];
      const defaultBoost = kind === "affiliation" ? 1.2 : 2.5;
      const boost = typeof item.boost === "number" ? item.boost : defaultBoost;
      const status = item.status && VALID_STATUSES2.has(item.status) ? item.status : "active";
      const source = item.source && VALID_SOURCES2.has(item.source) ? item.source : "manual";
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO tracked_entities (
             id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             kind = excluded.kind,
             name = excluded.name,
             display_name = excluded.display_name,
             aliases_json = excluded.aliases_json,
             affiliation = excluded.affiliation,
             topics_json = excluded.topics_json,
             boost = excluded.boost,
             status = excluded.status,
             source = excluded.source,
             updated_at = excluded.updated_at`
        ).bind(
          id,
          kind,
          name,
          displayName,
          JSON.stringify(aliases),
          affiliation,
          JSON.stringify(topics),
          boost,
          status,
          source,
          updatedAt
        )
      );
      upsertedIds.push(id);
    }
    for (let i = 0; i < stmts.length; i += 100) {
      await c.env.DB.batch(stmts.slice(i, i + 100));
    }
    return c.json({ upserted: upsertedIds.length, ids: upsertedIds }, 201);
  });
  router.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await c.env.DB.prepare("SELECT * FROM tracked_entities WHERE id = ?").bind(id).first();
    if (!existing) {
      return c.json({ error: "Tracked entity not found" }, 404);
    }
    const body = await c.req.json();
    const name = body.name?.trim() || existing.name;
    const displayName = body.display_name !== void 0 ? body.display_name.trim() || name : existing.display_name;
    const aliasesJson = Array.isArray(body.aliases) ? JSON.stringify(body.aliases.map((a) => String(a).trim()).filter(Boolean)) : existing.aliases_json;
    const affiliation = body.affiliation !== void 0 ? body.affiliation.trim() : existing.affiliation;
    const topicsJson = Array.isArray(body.topics) ? JSON.stringify(body.topics.map((t) => String(t).trim()).filter(Boolean)) : existing.topics_json;
    const boost = typeof body.boost === "number" ? body.boost : existing.boost;
    const status = body.status && VALID_STATUSES2.has(body.status) ? body.status : existing.status;
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await c.env.DB.prepare(
      `UPDATE tracked_entities
       SET name = ?, display_name = ?, aliases_json = ?, affiliation = ?, topics_json = ?, boost = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).bind(name, displayName, aliasesJson, affiliation, topicsJson, boost, status, updatedAt, id).run();
    const updated = await c.env.DB.prepare("SELECT * FROM tracked_entities WHERE id = ?").bind(id).first();
    return c.json({ item: serializeTrackedEntity(updated) });
  });
  router.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const res = await c.env.DB.prepare("DELETE FROM tracked_entities WHERE id = ?").bind(id).run();
    if (!res.meta.changes) {
      return c.json({ error: "Tracked entity not found" }, 404);
    }
    return c.json({ deleted: true, id });
  });
  return router;
}

// src/intel/repo_sources.ts
async function listIntelSources(db, filter = {}) {
  const clauses = [];
  const binds = [];
  if (filter.runtime) {
    clauses.push("runtime = ?");
    binds.push(filter.runtime);
  }
  if (filter.status) {
    clauses.push("status = ?");
    binds.push(filter.status);
  } else if (!filter.includeDeleted) {
    clauses.push("status != 'deleted'");
  }
  if (filter.group) {
    clauses.push("category_group = ?");
    binds.push(filter.group);
  }
  if (filter.channel) {
    clauses.push("channel = ?");
    binds.push(filter.channel);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const sql = `SELECT * FROM intel_sources ${where} ORDER BY category_group ASC, weight DESC, name ASC`;
  const { results } = await db.prepare(sql).bind(...binds).all();
  return results.map(serializeIntelSource);
}
async function getIntelSource(db, id) {
  const row = await db.prepare("SELECT * FROM intel_sources WHERE id = ?").bind(id).first();
  return row ? serializeIntelSource(row) : null;
}
async function upsertIntelSource(db, input) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const id = (input.id || "").trim() || slugifySourceId(input.name);
  const runtime = input.runtime || "cloud";
  const rulesJson = JSON.stringify(input.rules ?? {});
  const topicsJson = JSON.stringify(input.topics ?? []);
  const weight = typeof input.weight === "number" ? input.weight : 1;
  const status = input.status || "active";
  const origin = input.source_origin || "api";
  await db.prepare(
    `INSERT INTO intel_sources (
         id, category_group, name, adapter, runtime, channel, default_category, region,
         target, rules_json, topics_json, weight, status, source_origin, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         category_group = excluded.category_group,
         name = excluded.name,
         adapter = excluded.adapter,
         runtime = excluded.runtime,
         channel = excluded.channel,
         default_category = excluded.default_category,
         region = excluded.region,
         target = excluded.target,
         rules_json = excluded.rules_json,
         topics_json = excluded.topics_json,
         weight = excluded.weight,
         status = excluded.status,
         source_origin = excluded.source_origin,
         updated_at = excluded.updated_at`
  ).bind(
    id,
    input.category_group,
    input.name,
    input.adapter,
    runtime,
    input.channel,
    input.default_category,
    (input.region || "\u5168\u7403").trim(),
    input.target,
    rulesJson,
    topicsJson,
    weight,
    status,
    origin,
    now
  ).run();
  const saved = await getIntelSource(db, id);
  if (!saved) throw new Error(`Failed to read back intel source: ${id}`);
  return saved;
}
async function patchIntelSource(db, id, patch) {
  const existing = await getIntelSource(db, id);
  if (!existing) return null;
  const updates = [];
  const binds = [];
  const simpleFields = [
    ["category_group", "category_group"],
    ["name", "name"],
    ["adapter", "adapter"],
    ["runtime", "runtime"],
    ["channel", "channel"],
    ["default_category", "default_category"],
    ["region", "region"],
    ["target", "target"],
    ["weight", "weight"],
    ["status", "status"],
    ["etag", "etag"],
    ["last_cursor", "last_cursor"],
    ["health_status", "health_status"],
    ["last_error", "last_error"]
  ];
  for (const [key, col] of simpleFields) {
    if (patch[key] !== void 0) {
      updates.push(`${col} = ?`);
      binds.push(patch[key]);
    }
  }
  if (patch.rules !== void 0) {
    updates.push("rules_json = ?");
    binds.push(JSON.stringify(patch.rules));
  }
  if (patch.topics !== void 0) {
    updates.push("topics_json = ?");
    binds.push(JSON.stringify(patch.topics));
  }
  if (updates.length === 0) return existing;
  updates.push("updated_at = ?");
  binds.push((/* @__PURE__ */ new Date()).toISOString());
  binds.push(id);
  await db.prepare(`UPDATE intel_sources SET ${updates.join(", ")} WHERE id = ?`).bind(...binds).run();
  return getIntelSource(db, id);
}
async function deleteIntelSource(db, id, hard = false) {
  if (hard) {
    const res2 = await db.prepare("DELETE FROM intel_sources WHERE id = ?").bind(id).run();
    return Number(res2.meta.changes ?? 0) > 0;
  }
  const res = await db.prepare("UPDATE intel_sources SET status = 'deleted', updated_at = ? WHERE id = ?").bind((/* @__PURE__ */ new Date()).toISOString(), id).run();
  return Number(res.meta.changes ?? 0) > 0;
}
async function applySourceRunReports(db, reports) {
  if (!reports || reports.length === 0) return 0;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  let updated = 0;
  for (const r of reports) {
    if (!r.source_id) continue;
    if (r.ok) {
      const res = await db.prepare(
        `UPDATE intel_sources
           SET last_ok_at = ?,
               last_error = NULL,
               health_status = ?,
               consecutive_failures = 0,
               etag = COALESCE(?, etag),
               last_cursor = COALESCE(?, last_cursor),
               updated_at = ?
           WHERE id = ?`
      ).bind(
        now,
        r.health_status || "ok",
        r.etag ?? null,
        r.last_cursor ?? null,
        now,
        r.source_id
      ).run();
      if (Number(res.meta.changes ?? 0) > 0) updated += 1;
    } else {
      const health = r.health_status || "warn";
      const res = await db.prepare(
        `UPDATE intel_sources
           SET last_error = ?,
               health_status = ?,
               consecutive_failures = consecutive_failures + 1,
               updated_at = ?
           WHERE id = ?`
      ).bind((r.error || "Unknown fetch error").slice(0, 500), health, now, r.source_id).run();
      if (Number(res.meta.changes ?? 0) > 0) updated += 1;
    }
  }
  return updated;
}

// src/intel/bitable_intel.ts
var VALID_ADAPTERS = /* @__PURE__ */ new Set([
  "rss",
  "html_list",
  "chaspark",
  "ccf_ddl",
  "web_search",
  "twitter",
  "xhs",
  "jobs_ats",
  "jobs_boss"
]);
var VALID_CATEGORIES = /* @__PURE__ */ new Set([
  "grant",
  "talent",
  "demand",
  "trend",
  "policy",
  "deadline"
]);
var VALID_STATUSES3 = /* @__PURE__ */ new Set(["active", "paused", "deleted"]);
var VALID_TRACKING = /* @__PURE__ */ new Set([
  "unreviewed",
  "interested",
  "applying",
  "submitted",
  "ignored"
]);
var HEALTH_LABEL = {
  idle: "\u5F85\u8FD0\u884C",
  ok: "\u6B63\u5E38",
  warn: "\u8FDE\u7EED\u5931\u8D25\u544A\u8B66",
  blocked_robots: "robots\u8DF3\u8FC7",
  auth_needed: "\u5F85\u767B\u5F55\u5237\u65B0"
};
var TRACKING_TO_ZH = {
  unreviewed: "\u672A\u8BC4\u4F30",
  interested: "\u5173\u6CE8\u4E2D",
  applying: "\u62DF\u7533\u62A5",
  submitted: "\u5DF2\u63D0\u4EA4",
  ignored: "\u5FFD\u7565"
};
var ZH_TO_TRACKING = {
  \u672A\u8BC4\u4F30: "unreviewed",
  \u5173\u6CE8\u4E2D: "interested",
  \u62DF\u7533\u62A5: "applying",
  \u5DF2\u63D0\u4EA4: "submitted",
  \u5FFD\u7565: "ignored",
  unreviewed: "unreviewed",
  interested: "interested",
  applying: "applying",
  submitted: "submitted",
  ignored: "ignored"
};
function fieldText(val) {
  if (val === null || val === void 0) return "";
  if (typeof val === "string") return val.trim();
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (Array.isArray(val)) {
    return val.map((v) => typeof v === "object" && v && "text" in v ? String(v.text ?? "") : String(v)).join(",").trim();
  }
  if (typeof val === "object" && "link" in val) {
    return String(val.link ?? "").trim();
  }
  return "";
}
async function listAllBitableRecords(feishu, appToken, tableId) {
  const records = [];
  let pageToken = "";
  while (true) {
    const q = pageToken ? `?page_size=500&page_token=${encodeURIComponent(pageToken)}` : "?page_size=500";
    const data = await feishu.bitableRequest(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records${q}`
    );
    records.push(...data.items ?? []);
    if (!data.has_more || !data.page_token) break;
    pageToken = data.page_token;
  }
  return records;
}
async function batchUpsertIntelRows(db, feishu, appToken, tableId, entityType, rows, counts) {
  if (rows.length === 0) return;
  const toCreate = rows.filter((r) => !r.recordId);
  const toUpdate = rows.filter((r) => Boolean(r.recordId));
  const now = (/* @__PURE__ */ new Date()).toISOString();
  for (let i = 0; i < toUpdate.length; i += 100) {
    const chunk = toUpdate.slice(i, i + 100);
    await feishu.bitableRequest(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_update`,
      {
        method: "POST",
        body: JSON.stringify({
          records: chunk.map((c) => ({ record_id: c.recordId, fields: c.fields }))
        })
      }
    );
    counts.updated += chunk.length;
    await db.batch(
      chunk.map(
        (c) => db.prepare(
          `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET
               bitable_record_id = excluded.bitable_record_id,
               last_synced_at = excluded.last_synced_at`
        ).bind(entityType, c.entityId, c.recordId, now)
      )
    );
  }
  for (let i = 0; i < toCreate.length; i += 100) {
    const chunk = toCreate.slice(i, i + 100);
    const resp = await feishu.bitableRequest(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_create`,
      {
        method: "POST",
        body: JSON.stringify({ records: chunk.map((c) => ({ fields: c.fields })) })
      }
    );
    const createdRecs = resp.records ?? [];
    const stmts = [];
    for (let j = 0; j < chunk.length; j++) {
      const rid = createdRecs[j]?.record_id;
      if (rid) {
        stmts.push(
          db.prepare(
            `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(entity_type, entity_id) DO UPDATE SET
                 bitable_record_id = excluded.bitable_record_id,
                 last_synced_at = excluded.last_synced_at`
          ).bind(entityType, chunk[j].entityId, rid, now)
        );
      }
      counts.created += 1;
    }
    if (stmts.length > 0) await db.batch(stmts);
  }
}
function parseTopicsList(raw2) {
  return raw2.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
}
async function syncIntelBitableTables(db, env, feishu) {
  const counts = {
    sources: { created: 0, updated: 0, pulled: 0 },
    grants: { created: 0, updated: 0, pulled: 0 }
  };
  const appToken = env.FEISHU_BITABLE_APP_TOKEN;
  if (!appToken) return counts;
  if (env.BITABLE_INTEL_SOURCES_TABLE_ID) {
    const tableId = env.BITABLE_INTEL_SOURCES_TABLE_ID;
    const remoteRecords = await listAllBitableRecords(feishu, appToken, tableId);
    const localSources = await listIntelSources(db, { includeDeleted: true });
    const localMap = new Map(localSources.map((s) => [s.id, s]));
    const remoteById = /* @__PURE__ */ new Map();
    for (const rec of remoteRecords) {
      const name = fieldText(rec.fields["\u76D1\u63A7\u6E90\u540D\u79F0"]);
      const target = fieldText(rec.fields["\u76EE\u6807\u5730\u5740\u6216\u8D26\u53F7\u6216\u5173\u952E\u8BCD"]);
      if (!name || !target) continue;
      const id = fieldText(rec.fields["\u6E90ID"]) || slugifySourceId(name);
      remoteById.set(id, rec);
      const rawAdapter = fieldText(rec.fields["\u9002\u914D\u5668"]);
      const adapter = VALID_ADAPTERS.has(rawAdapter) ? rawAdapter : "rss";
      const rawCat = fieldText(rec.fields["\u9ED8\u8BA4\u60C5\u62A5\u7C7B\u522B"]);
      const defaultCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : "trend";
      const runtime = fieldText(rec.fields["\u8FD0\u884C\u901A\u9053"]) === "local" ? "local" : "cloud";
      const rawStatus = fieldText(rec.fields["\u72B6\u6001"]);
      const status = VALID_STATUSES3.has(rawStatus) ? rawStatus : "active";
      const group = fieldText(rec.fields["\u5206\u7C7B\u7EC4"]) || "4_\u5168\u7403\u5927\u5382\u4E0E\u5B9E\u9A8C\u5BA4\u535A\u5BA2";
      const channel = fieldText(rec.fields["\u6E20\u9053"]) || (adapter === "twitter" ? "twitter" : adapter === "xhs" ? "xiaohongshu" : group.startsWith("1_") ? "gov" : group.startsWith("6_") ? "wechat" : "blog");
      const weightVal = Number(rec.fields["\u6743\u91CD"]);
      const weight = Number.isFinite(weightVal) && weightVal > 0 ? weightVal : 1;
      const rules = safeJsonParse(
        fieldText(rec.fields["\u8FC7\u6EE4\u4E0E\u89E3\u6790\u89C4\u5219JSON"]),
        {}
      );
      const topics = parseTopicsList(fieldText(rec.fields["\u7ED1\u5B9A\u7814\u7A76\u65B9\u5411"]));
      const existing = localMap.get(id);
      const isBitableOwned = !existing || existing.source_origin === "bitable";
      const remoteChanged = isBitableOwned && (!existing || existing.name !== name || existing.target !== target || existing.status !== status || existing.category_group !== group || existing.weight !== weight);
      const statusToggled = Boolean(existing && !isBitableOwned && existing.status !== status);
      if (remoteChanged) {
        const saved = await upsertIntelSource(db, {
          id,
          category_group: group,
          name,
          adapter,
          runtime,
          channel,
          default_category: defaultCategory,
          target,
          rules,
          topics,
          weight,
          status,
          source_origin: "bitable"
        });
        localMap.set(id, saved);
        counts.sources.pulled += 1;
      } else if (statusToggled && existing) {
        const saved = await upsertIntelSource(db, {
          ...existing,
          status
        });
        localMap.set(id, saved);
        counts.sources.pulled += 1;
      }
    }
    const pendingSources = [];
    for (const src of localMap.values()) {
      if (src.status === "deleted" && !remoteById.has(src.id)) continue;
      const remote = remoteById.get(src.id);
      pendingSources.push({
        entityId: src.id,
        recordId: remote?.record_id,
        fields: {
          \u6E90ID: src.id,
          \u5206\u7C7B\u7EC4: src.category_group,
          \u76D1\u63A7\u6E90\u540D\u79F0: src.name,
          \u9002\u914D\u5668: src.adapter,
          \u8FD0\u884C\u901A\u9053: src.runtime,
          \u9ED8\u8BA4\u60C5\u62A5\u7C7B\u522B: src.default_category,
          \u76EE\u6807\u5730\u5740\u6216\u8D26\u53F7\u6216\u5173\u952E\u8BCD: src.target,
          \u8FC7\u6EE4\u4E0E\u89E3\u6790\u89C4\u5219JSON: JSON.stringify(src.rules),
          \u7ED1\u5B9A\u7814\u7A76\u65B9\u5411: src.topics.join(", "),
          \u6743\u91CD: src.weight,
          \u72B6\u6001: src.status,
          \u6700\u8FD1\u6210\u529F\u65F6\u95F4: src.last_ok_at || "",
          \u5065\u5EB7\u72B6\u6001: HEALTH_LABEL[src.health_status] || src.health_status
        }
      });
    }
    await batchUpsertIntelRows(
      db,
      feishu,
      appToken,
      tableId,
      "intel_source",
      pendingSources,
      counts.sources
    );
  }
  if (env.BITABLE_INTEL_GRANTS_TABLE_ID) {
    const tableId = env.BITABLE_INTEL_GRANTS_TABLE_ID;
    const remoteRecords = await listAllBitableRecords(feishu, appToken, tableId);
    const remoteByItemId = /* @__PURE__ */ new Map();
    for (const rec of remoteRecords) {
      const itemId = fieldText(rec.fields["\u60C5\u62A5ID"]);
      if (!itemId) continue;
      remoteByItemId.set(itemId, rec);
      const statusText = fieldText(rec.fields["\u56E2\u961F\u8DDF\u8FDB\u72B6\u6001"]);
      const mapped = ZH_TO_TRACKING[statusText];
      if (mapped && VALID_TRACKING.has(mapped)) {
        const updated = await patchIntelItem(db, itemId, { tracking_status: mapped });
        if (updated) counts.grants.pulled += 1;
      }
    }
    const grants = await listIntelItems(db, { category: "grant", limit: 100 });
    const talents = await listIntelItems(db, { category: "talent", limit: 60 });
    const demands = await listIntelItems(db, { category: "demand", limit: 50 });
    const todayMs = Date.now();
    const pendingGrants = [];
    for (const item of [...grants, ...talents, ...demands]) {
      const daysLeft = item.deadline_at ? Math.ceil((Date.parse(item.deadline_at) - todayMs) / 864e5) : null;
      const remote = remoteByItemId.get(item.id);
      const catLabel = item.category === "grant" ? "\u9879\u76EE\u7533\u62A5" : item.category === "talent" ? "\u4EBA\u624D\u5E3D\u5B50" : "\u4EA7\u4E1A\u9700\u6C42/\u60AC\u8D4F";
      pendingGrants.push({
        entityId: item.id,
        recordId: remote?.record_id,
        fields: {
          \u60C5\u62A5ID: item.id,
          \u7C7B\u522B: catLabel,
          \u9879\u76EE\u6807\u9898: `[${item.region}] ${item.title_zh}`,
          \u8D44\u52A9\u6216\u53D1\u699C\u65B9: item.funder || item.author_or_org,
          \u7ECF\u8D39\u989D\u5EA6: item.funding_amount || "",
          \u622A\u6B62\u65E5\u671F: item.deadline_at || "",
          \u5269\u4F59\u5929\u6570: daysLeft !== null ? String(daysLeft) : "",
          \u5339\u914D\u65B9\u5411: item.topics.join(", "),
          \u7ACB\u9879\u542F\u793A: item.takeaway_zh || item.summary_zh.slice(0, 140),
          \u539F\u6587\u94FE\u63A5: item.primary_url,
          \u56E2\u961F\u8DDF\u8FDB\u72B6\u6001: TRACKING_TO_ZH[item.tracking_status] || "\u672A\u8BC4\u4F30"
        }
      });
    }
    await batchUpsertIntelRows(
      db,
      feishu,
      appToken,
      tableId,
      "intel_grant",
      pendingGrants,
      counts.grants
    );
  }
  return counts;
}

// src/intel/repo_jobs.ts
function serializeJobSnapshot(row) {
  return {
    id: row.id,
    snapshot_date: row.snapshot_date,
    org_id: row.org_id,
    org_name: row.org_name,
    region: row.region || "\u5168\u7403",
    channel: row.channel || "ats",
    total_openings: row.total_openings,
    ai_research_openings: row.ai_research_openings,
    role_breakdown: safeJsonParse(row.role_breakdown_json, {}),
    top_jobs: safeJsonParse(row.top_jobs_json, []),
    trend_summary_zh: row.trend_summary_zh || "",
    source_url: row.source_url || "",
    created_at: row.created_at
  };
}
async function ingestJobSnapshots(db, snapshots) {
  if (!snapshots.length) return 0;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  let saved = 0;
  for (const s of snapshots) {
    if (!s.org_id || !s.snapshot_date) continue;
    const id = `job_${s.snapshot_date.replace(/-/g, "")}_${s.org_id}`;
    await db.prepare(
      `INSERT INTO intel_job_snapshots (
           id, snapshot_date, org_id, org_name, region, channel,
           total_openings, ai_research_openings, role_breakdown_json,
           top_jobs_json, trend_summary_zh, source_url, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(snapshot_date, org_id) DO UPDATE SET
           org_name = excluded.org_name,
           region = excluded.region,
           channel = excluded.channel,
           total_openings = excluded.total_openings,
           ai_research_openings = excluded.ai_research_openings,
           role_breakdown_json = excluded.role_breakdown_json,
           top_jobs_json = excluded.top_jobs_json,
           trend_summary_zh = excluded.trend_summary_zh,
           source_url = excluded.source_url,
           created_at = excluded.created_at`
    ).bind(
      id,
      s.snapshot_date,
      s.org_id,
      s.org_name,
      s.region || "\u5168\u7403",
      s.channel || "ats",
      s.total_openings,
      s.ai_research_openings ?? s.total_openings,
      JSON.stringify(s.role_breakdown ?? {}),
      JSON.stringify((s.top_jobs ?? []).slice(0, 12)),
      s.trend_summary_zh || "",
      s.source_url || "",
      now
    ).run();
    saved += 1;
  }
  return saved;
}
async function listLatestJobSnapshots(db) {
  const { results } = await db.prepare(
    `SELECT j.* FROM intel_job_snapshots j
       INNER JOIN (
         SELECT org_id, MAX(snapshot_date) AS max_date
         FROM intel_job_snapshots
         GROUP BY org_id
       ) latest ON j.org_id = latest.org_id AND j.snapshot_date = latest.max_date
       ORDER BY j.total_openings DESC`
  ).all();
  return results.map(serializeJobSnapshot);
}

// src/intel/repo_synthesis.ts
function serializeSynthesis(row) {
  return {
    id: row.id,
    report_date: row.report_date,
    headline_zh: row.headline_zh,
    executive_summary_zh: row.executive_summary_zh,
    convergences: safeJsonParse(row.convergences_json, []),
    blindspots: safeJsonParse(row.blindspots_json, []),
    recommendations: safeJsonParse(row.recommendations_json, []),
    radar_points: safeJsonParse(row.radar_points_json, []),
    created_at: row.created_at
  };
}
async function upsertSynthesisReport(db, input) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const id = `syn_${input.report_date.replace(/-/g, "")}`;
  await db.prepare(
    `INSERT INTO intel_synthesis_reports (
         id, report_date, headline_zh, executive_summary_zh,
         convergences_json, blindspots_json, recommendations_json, radar_points_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(report_date) DO UPDATE SET
         headline_zh = excluded.headline_zh,
         executive_summary_zh = excluded.executive_summary_zh,
         convergences_json = excluded.convergences_json,
         blindspots_json = excluded.blindspots_json,
         recommendations_json = excluded.recommendations_json,
         radar_points_json = excluded.radar_points_json,
         created_at = excluded.created_at`
  ).bind(
    id,
    input.report_date,
    input.headline_zh,
    input.executive_summary_zh,
    JSON.stringify(input.convergences ?? []),
    JSON.stringify(input.blindspots ?? []),
    JSON.stringify(input.recommendations ?? []),
    JSON.stringify(input.radar_points ?? []),
    now
  ).run();
  const row = await db.prepare("SELECT * FROM intel_synthesis_reports WHERE report_date = ?").bind(input.report_date).first();
  if (!row) throw new Error(`Failed to read back synthesis report: ${input.report_date}`);
  return serializeSynthesis(row);
}
async function getLatestSynthesisReport(db) {
  const row = await db.prepare("SELECT * FROM intel_synthesis_reports ORDER BY report_date DESC LIMIT 1").first();
  return row ? serializeSynthesis(row) : null;
}

// src/intel/routes_sources.ts
var VALID_ADAPTERS2 = /* @__PURE__ */ new Set([
  "rss",
  "html_list",
  "chaspark",
  "ccf_ddl",
  "web_search",
  "gov_policy",
  "hackernews",
  "twitter",
  "xhs",
  "zhihu",
  "bilibili",
  "jianyu",
  "douyin",
  "jobs_ats",
  "jobs_boss"
]);
var VALID_CATEGORIES2 = /* @__PURE__ */ new Set(["grant", "talent", "demand", "trend", "policy", "deadline"]);
function validateSourceInput(item) {
  if (!item.category_group?.trim()) return "Missing category_group";
  if (!item.name?.trim()) return "Missing name";
  if (!item.adapter || !VALID_ADAPTERS2.has(item.adapter)) {
    return `Invalid adapter: ${String(item.adapter)}`;
  }
  if (!item.channel?.trim()) return "Missing channel";
  if (!item.default_category || !VALID_CATEGORIES2.has(item.default_category)) {
    return `Invalid default_category: ${String(item.default_category)}`;
  }
  if (!item.target?.trim()) return "Missing target";
  return null;
}
function createIntelSourcesRouter() {
  const router = new Hono3();
  router.get("/", async (c) => {
    const sources = await listIntelSources(c.env.DB, {
      runtime: c.req.query("runtime") || void 0,
      status: c.req.query("status") || void 0,
      group: c.req.query("group") || void 0,
      channel: c.req.query("channel") || void 0,
      includeDeleted: c.req.query("include_deleted") === "true"
    });
    return c.json({ sources });
  });
  router.get("/:id", async (c) => {
    const source = await getIntelSource(c.env.DB, c.req.param("id"));
    if (!source) return c.json({ error: "Intel source not found" }, 404);
    return c.json({ source });
  });
  router.post("/", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if ("sources" in body && Array.isArray(body.sources)) {
      let upserted = 0;
      for (const item of body.sources) {
        const err2 = validateSourceInput(item);
        if (err2) return c.json({ error: `${err2} (name=${item.name ?? ""})` }, 400);
        await upsertIntelSource(c.env.DB, item);
        upserted += 1;
      }
      return c.json({ upserted }, 201);
    }
    const single = body;
    const err = validateSourceInput(single);
    if (err) return c.json({ error: err }, 400);
    const saved = await upsertIntelSource(c.env.DB, single);
    return c.json({ source: saved }, 201);
  });
  router.patch("/:id", async (c) => {
    let patch;
    try {
      patch = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (patch.adapter && !VALID_ADAPTERS2.has(patch.adapter)) {
      return c.json({ error: `Invalid adapter: ${patch.adapter}` }, 400);
    }
    if (patch.default_category && !VALID_CATEGORIES2.has(patch.default_category)) {
      return c.json({ error: `Invalid default_category: ${patch.default_category}` }, 400);
    }
    const updated = await patchIntelSource(c.env.DB, c.req.param("id"), patch);
    if (!updated) return c.json({ error: "Intel source not found" }, 404);
    return c.json({ source: updated });
  });
  router.delete("/:id", async (c) => {
    const hard = c.req.query("hard") === "true";
    const id = c.req.param("id");
    const ok = await deleteIntelSource(c.env.DB, id, hard);
    if (!ok) return c.json({ error: "Intel source not found" }, 404);
    return c.json({ deleted: true, id, hard });
  });
  return router;
}

// src/intel/routes_items.ts
var VALID_TRACKING_STATUSES = /* @__PURE__ */ new Set([
  "unreviewed",
  "interested",
  "applying",
  "submitted",
  "ignored"
]);
function createIntelItemsRouter(options = {}) {
  const router = new Hono3();
  router.route("/sources", createIntelSourcesRouter());
  router.post("/sync/bitable", async (c) => {
    try {
      const feishu = new FeishuClient(c.env, options.fetchImpl);
      const counts = await syncIntelBitableTables(c.env.DB, c.env, feishu);
      return c.json(counts);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });
  router.post("/check-hashes", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (!Array.isArray(body.url_hashes)) {
      return c.json({ error: "url_hashes must be an array" }, 400);
    }
    const existing = await checkSeenUrlHashes(c.env.DB, body.url_hashes);
    return c.json({ existing });
  });
  router.post("/ingest", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const items = Array.isArray(body.items) ? body.items : [];
    const reports = Array.isArray(body.source_statuses) ? body.source_statuses : [];
    const ingestRes = await ingestIntelItems(c.env.DB, items);
    const sourcesUpdated = await applySourceRunReports(c.env.DB, reports);
    if (body.notify_feishu !== false && ingestRes.new_high_grants.length > 0 && options.onNewHighGrants) {
      try {
        await options.onNewHighGrants(
          c.env.DB,
          c.env,
          ingestRes.new_high_grants,
          options.fetchImpl
        );
      } catch {
      }
    }
    return c.json({
      inserted: ingestRes.inserted,
      merged: ingestRes.merged,
      dropped_recorded: ingestRes.dropped_recorded,
      sources_updated: sourcesUpdated,
      notified_grants: ingestRes.new_high_grants.length
    });
  });
  router.get("/items", async (c) => {
    const limitRaw = Number(c.req.query("limit") || 50);
    const offsetRaw = Number(c.req.query("offset") || 0);
    const daysRaw = c.req.query("days") ? Number(c.req.query("days")) : void 0;
    const items = await listIntelItems(c.env.DB, {
      category: c.req.query("category") || void 0,
      channel: c.req.query("channel") || void 0,
      topic: c.req.query("topic") || void 0,
      tracking_status: c.req.query("tracking_status") || void 0,
      q: c.req.query("q") || void 0,
      open_only: c.req.query("open_only") === "true",
      days: Number.isFinite(daysRaw) ? daysRaw : void 0,
      limit: Number.isFinite(limitRaw) ? limitRaw : 50,
      offset: Number.isFinite(offsetRaw) ? offsetRaw : 0
    });
    return c.json({ items });
  });
  router.patch("/items/:id", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (body.tracking_status && !VALID_TRACKING_STATUSES.has(body.tracking_status)) {
      return c.json({ error: `Invalid tracking_status: ${body.tracking_status}` }, 400);
    }
    const updated = await patchIntelItem(c.env.DB, c.req.param("id"), body);
    if (!updated) return c.json({ error: "Intel item not found" }, 404);
    return c.json({ item: updated });
  });
  router.delete("/items/:id", async (c) => {
    const id = c.req.param("id");
    const ok = await deleteIntelItem(c.env.DB, id);
    if (!ok) return c.json({ error: "Intel item not found" }, 404);
    return c.json({ deleted: true, id });
  });
  router.post("/items/purge", async (c) => {
    const clearSeen = c.req.query("clear_seen") === "true";
    const deleted = await purgeAllIntelItems(c.env.DB, clearSeen);
    return c.json({ purged: deleted, clear_seen: clearSeen });
  });
  router.get("/jobs", async (c) => {
    const snapshots = await listLatestJobSnapshots(c.env.DB);
    return c.json({ jobs_radar: snapshots });
  });
  router.post("/jobs/ingest", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const saved = await ingestJobSnapshots(c.env.DB, body.snapshots || []);
    return c.json({ saved });
  });
  router.get("/synthesis/latest", async (c) => {
    const report = await getLatestSynthesisReport(c.env.DB);
    return c.json({ synthesis: report });
  });
  router.post("/synthesis", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (!body.report_date || !body.headline_zh || !body.executive_summary_zh) {
      return c.json({ error: "Missing required synthesis fields" }, 400);
    }
    const saved = await upsertSynthesisReport(c.env.DB, body);
    return c.json({ synthesis: saved }, 201);
  });
  return router;
}

// src/intel/snapshot.ts
async function buildIntelSnapshot(db) {
  const now = /* @__PURE__ */ new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const minus7d = new Date(now.getTime() - 7 * 864e5).toISOString().slice(0, 10);
  const plus14d = new Date(now.getTime() + 14 * 864e5).toISOString().slice(0, 10);
  const plus120d = new Date(now.getTime() + 120 * 864e5).toISOString().slice(0, 10);
  const minus14dIso = new Date(now.getTime() - 14 * 864e5).toISOString();
  const minus30dIso = new Date(now.getTime() - 30 * 864e5).toISOString();
  const todayStartIso = `${todayStr}T00:00:00`;
  const [
    grantsRes,
    talentsRes,
    demandsRes,
    trendsRes,
    deadlinesRes,
    sourcesRes,
    papers14dRes,
    todayCntRow,
    jobsRadar,
    latestSynthesis
  ] = await Promise.all([
    db.prepare(
      `SELECT * FROM intel_items
         WHERE category = 'grant' AND (deadline_at IS NULL OR deadline_at >= ?)
         ORDER BY CASE WHEN deadline_at IS NULL THEN 1 ELSE 0 END ASC, deadline_at ASC, score DESC
         LIMIT 50`
    ).bind(minus7d).all(),
    db.prepare(
      `SELECT * FROM intel_items
         WHERE category = 'talent' AND (deadline_at IS NULL OR deadline_at >= ?)
         ORDER BY CASE WHEN deadline_at IS NULL THEN 1 ELSE 0 END ASC, deadline_at ASC, score DESC
         LIMIT 40`
    ).bind(minus7d).all(),
    db.prepare(
      `SELECT * FROM intel_items
         WHERE category IN ('demand', 'policy') AND published_at >= ?
         ORDER BY published_at DESC, score DESC
         LIMIT 60`
    ).bind(minus30dIso).all(),
    db.prepare(
      `SELECT * FROM intel_items
         WHERE category = 'trend' AND published_at >= ?
         ORDER BY published_at DESC, score DESC
         LIMIT 60`
    ).bind(minus14dIso).all(),
    db.prepare(
      `SELECT * FROM intel_items
         WHERE category = 'deadline' AND deadline_at >= ? AND deadline_at <= ?
         ORDER BY deadline_at ASC
         LIMIT 30`
    ).bind(todayStr, plus120d).all(),
    db.prepare("SELECT * FROM intel_sources WHERE status = 'active'").all(),
    db.prepare("SELECT topic FROM papers WHERE published_date >= ?").bind(minus14dIso.slice(0, 10)).all(),
    db.prepare("SELECT COUNT(*) AS cnt FROM intel_items WHERE created_at >= ?").bind(todayStartIso).first(),
    listLatestJobSnapshots(db),
    getLatestSynthesisReport(db)
  ]);
  const grants = grantsRes.results.map(serializeIntelItem);
  const talents = talentsRes.results.map(serializeIntelItem);
  const demands = demandsRes.results.map(serializeIntelItem);
  const trends = trendsRes.results.map(serializeIntelItem);
  const deadlines = deadlinesRes.results.map(serializeIntelItem);
  const openGrants = grants.filter((g) => !g.deadline_at || g.deadline_at >= todayStr);
  const openTalents = talents.filter((t) => !t.deadline_at || t.deadline_at >= todayStr);
  const closingSoon = [...openGrants, ...openTalents].filter(
    (g) => Boolean(g.deadline_at) && g.deadline_at <= plus14d
  );
  const totalJobOpenings = jobsRadar.reduce((sum, j) => sum + j.total_openings, 0);
  const regionSet = /* @__PURE__ */ new Set(["\u56FD\u5BB6\u7EA7", "\u5E7F\u4E1C\u7701", "\u6DF1\u5733\u5E02"]);
  for (const s of sourcesRes.results) {
    if (s.region && s.region !== "global") regionSet.add(s.region);
  }
  for (const it of [...grants, ...talents, ...demands]) {
    if (it.region && it.region !== "global") regionSet.add(it.region);
  }
  const groupMap = /* @__PURE__ */ new Map();
  let healthySources = 0;
  for (const s of sourcesRes.results) {
    const g = groupMap.get(s.category_group) ?? {
      total: 0,
      healthy: 0,
      warn: 0,
      last_ok_at: null
    };
    g.total += 1;
    if (s.health_status === "ok" || s.health_status === "idle") {
      g.healthy += 1;
      healthySources += 1;
    } else {
      g.warn += 1;
    }
    if (s.last_ok_at && (!g.last_ok_at || s.last_ok_at > g.last_ok_at)) {
      g.last_ok_at = s.last_ok_at;
    }
    groupMap.set(s.category_group, g);
  }
  const pulseMap = /* @__PURE__ */ new Map();
  const ensureTopic = (topic) => {
    const cur = pulseMap.get(topic) ?? {
      papers_count: 0,
      trends_count: 0,
      grants_demands_count: 0
    };
    pulseMap.set(topic, cur);
    return cur;
  };
  for (const p of papers14dRes.results) {
    if (p.topic) ensureTopic(p.topic).papers_count += 1;
  }
  for (const t of trends) {
    for (const topic of t.topics) ensureTopic(topic).trends_count += 1;
  }
  for (const gd of [...grants, ...demands]) {
    for (const topic of gd.topics) ensureTopic(topic).grants_demands_count += 1;
  }
  const topicPulse = [...pulseMap.entries()].map(([topic, counts]) => ({ topic, ...counts })).sort(
    (a, b) => b.grants_demands_count * 3 + b.trends_count * 2 + b.papers_count - (a.grants_demands_count * 3 + a.trends_count * 2 + a.papers_count)
  ).slice(0, 15);
  const paperIds = /* @__PURE__ */ new Set();
  for (const it of [...grants, ...demands, ...trends]) {
    for (const pid of it.related_paper_ids) paperIds.add(pid);
  }
  const relatedPapersMap = {};
  const idList = [...paperIds].slice(0, 100);
  if (idList.length > 0) {
    const ph = idList.map(() => "?").join(",");
    const { results: paperRows } = await db.prepare(
      `SELECT paper_id, title_zh, topic, published_date, site_url FROM papers WHERE paper_id IN (${ph})`
    ).bind(...idList).all();
    for (const pr of paperRows) {
      relatedPapersMap[pr.paper_id] = {
        title_zh: pr.title_zh,
        topic: pr.topic,
        published_date: pr.published_date,
        site_url: pr.site_url
      };
    }
  }
  return {
    generated_at: now.toISOString(),
    summary: {
      open_grants_count: openGrants.length,
      open_talents_count: openTalents.length,
      closing_soon_count: closingSoon.length,
      today_new_count: Number(todayCntRow?.cnt ?? 0),
      active_sources_count: sourcesRes.results.length,
      healthy_sources_count: healthySources,
      total_job_openings: totalJobOpenings
    },
    regions: [...regionSet],
    grants,
    talents,
    demands,
    trends,
    deadlines,
    jobs_radar: jobsRadar,
    synthesis: latestSynthesis,
    topic_pulse: topicPulse,
    related_papers_map: relatedPapersMap,
    source_health_by_group: [...groupMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([category_group, v]) => ({ category_group, ...v }))
  };
}

// src/intel/routes_public.ts
function createIntelPublicRouter() {
  const router = new Hono3();
  router.get("/snapshot", async (c) => {
    const snapshot = await buildIntelSnapshot(c.env.DB);
    const origin = c.env.SITE_BASE_URL ? new URL(c.env.SITE_BASE_URL).origin : "*";
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    return c.json(snapshot);
  });
  router.options("/snapshot", (c) => {
    const origin = c.env.SITE_BASE_URL ? new URL(c.env.SITE_BASE_URL).origin : "*";
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    return c.body(null, 204);
  });
  return router;
}

// src/cyber/types.ts
function safeParseStringArray(raw2) {
  if (!raw2) return [];
  try {
    const parsed = JSON.parse(raw2);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}
function serializeCyberTopic(row) {
  return {
    id: row.id,
    lesson_no: Number(row.lesson_no),
    stage: row.stage,
    stage_label: row.stage_label,
    module: row.module,
    title: row.title,
    objectives: safeParseStringArray(row.objectives_json),
    status: row.status,
    updated_at: row.updated_at
  };
}

// src/cyber/repo_cyber.ts
async function listCyberTopics(db, filters = {}) {
  const clauses = [];
  const binds = [];
  if (filters.stage) {
    clauses.push("stage = ?");
    binds.push(filters.stage);
  }
  if (filters.status) {
    clauses.push("status = ?");
    binds.push(filters.status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const { results } = await db.prepare(`SELECT * FROM cyber_topics ${where} ORDER BY lesson_no ASC`).bind(...binds).all();
  return results.map(serializeCyberTopic);
}
async function upsertCyberTopic(db, input) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const status = input.status ?? "pending";
  const objectivesJson = JSON.stringify(input.objectives ?? []);
  await db.prepare(
    `INSERT INTO cyber_topics (id, lesson_no, stage, stage_label, module, title, objectives_json, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         lesson_no = excluded.lesson_no,
         stage = excluded.stage,
         stage_label = excluded.stage_label,
         module = excluded.module,
         title = excluded.title,
         objectives_json = excluded.objectives_json,
         status = CASE WHEN cyber_topics.status = 'published' THEN 'published' ELSE excluded.status END,
         updated_at = excluded.updated_at`
  ).bind(
    input.id,
    input.lesson_no,
    input.stage,
    input.stage_label,
    input.module,
    input.title,
    objectivesJson,
    status,
    now
  ).run();
  const row = await db.prepare("SELECT * FROM cyber_topics WHERE id = ?").bind(input.id).first();
  if (!row) throw new Error(`Failed to read cyber_topic ${input.id}`);
  return serializeCyberTopic(row);
}
async function patchCyberTopic(db, id, patch) {
  const existing = await db.prepare("SELECT * FROM cyber_topics WHERE id = ?").bind(id).first();
  if (!existing) return null;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await db.prepare(
    `UPDATE cyber_topics
       SET lesson_no = ?, stage = ?, stage_label = ?, module = ?, title = ?, objectives_json = ?, status = ?, updated_at = ?
       WHERE id = ?`
  ).bind(
    patch.lesson_no ?? existing.lesson_no,
    patch.stage ?? existing.stage,
    patch.stage_label ?? existing.stage_label,
    patch.module ?? existing.module,
    patch.title ?? existing.title,
    patch.objectives !== void 0 ? JSON.stringify(patch.objectives) : existing.objectives_json,
    patch.status ?? existing.status,
    now,
    id
  ).run();
  const updated = await db.prepare("SELECT * FROM cyber_topics WHERE id = ?").bind(id).first();
  return updated ? serializeCyberTopic(updated) : null;
}
async function deleteCyberTopic(db, id) {
  const res = await db.prepare("DELETE FROM cyber_topics WHERE id = ?").bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}
async function listCyberLessons(db, limit = 100) {
  const safeLimit = Math.max(1, Math.min(limit, 300));
  const { results } = await db.prepare("SELECT * FROM cyber_lessons ORDER BY lesson_no DESC LIMIT ?").bind(safeLimit).all();
  return results;
}
async function upsertCyberLesson(db, input) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await db.prepare(
    `INSERT INTO cyber_lessons (
         id, lesson_no, topic_id, stage, stage_label, module, title, summary_zh,
         audio_filename, audio_url, audio_duration_sec, audio_size_bytes, audio_status,
         site_url, published_date, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         summary_zh = excluded.summary_zh,
         audio_filename = excluded.audio_filename,
         audio_url = excluded.audio_url,
         audio_duration_sec = excluded.audio_duration_sec,
         audio_size_bytes = excluded.audio_size_bytes,
         audio_status = excluded.audio_status,
         site_url = excluded.site_url,
         published_date = excluded.published_date`
  ).bind(
    input.id,
    input.lesson_no,
    input.topic_id,
    input.stage,
    input.stage_label,
    input.module ?? "",
    input.title,
    input.summary_zh,
    input.audio_filename ?? null,
    input.audio_url ?? null,
    Number(input.audio_duration_sec ?? 0),
    Number(input.audio_size_bytes ?? 0),
    input.audio_status ?? "ready",
    input.site_url ?? "",
    input.published_date,
    now
  ).run();
  await db.prepare("UPDATE cyber_topics SET status = 'published', updated_at = ? WHERE id = ?").bind(now, input.topic_id).run();
  const row = await db.prepare("SELECT * FROM cyber_lessons WHERE id = ?").bind(input.id).first();
  if (!row) throw new Error(`Failed to read cyber_lesson ${input.id}`);
  return row;
}

// src/cyber/routes_cyber.ts
var VALID_TOPIC_STATUSES = /* @__PURE__ */ new Set(["pending", "published", "skipped"]);
var SAFE_AUDIO_FILENAME_RE = /^[a-zA-Z0-9._-]+\.mp3$/;
var DEFAULT_RELEASE_TAG = "cyber-class-audio";
function createCyberApiRouter() {
  const router = new Hono3();
  router.get("/topics", async (c) => {
    const topics = await listCyberTopics(c.env.DB, {
      stage: c.req.query("stage") || void 0,
      status: c.req.query("status") || void 0
    });
    return c.json({ topics });
  });
  router.post("/topics", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if ("topics" in body && Array.isArray(body.topics)) {
      let upserted = 0;
      for (const t of body.topics) {
        if (!t.id || !t.title || !Number.isInteger(t.lesson_no)) {
          return c.json({ error: `Invalid cyber topic entry: ${t.id ?? ""}` }, 400);
        }
        await upsertCyberTopic(c.env.DB, t);
        upserted += 1;
      }
      return c.json({ upserted }, 201);
    }
    const single = body;
    if (!single.id || !single.title || !Number.isInteger(single.lesson_no)) {
      return c.json({ error: "Missing required topic fields (id, lesson_no, title)" }, 400);
    }
    const saved = await upsertCyberTopic(c.env.DB, single);
    return c.json({ topic: saved }, 201);
  });
  router.patch("/topics/:id", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (body.status && !VALID_TOPIC_STATUSES.has(body.status)) {
      return c.json({ error: `Invalid status: ${body.status}` }, 400);
    }
    const updated = await patchCyberTopic(c.env.DB, c.req.param("id"), body);
    if (!updated) return c.json({ error: "Cyber topic not found" }, 404);
    return c.json({ topic: updated });
  });
  router.delete("/topics/:id", async (c) => {
    const ok = await deleteCyberTopic(c.env.DB, c.req.param("id"));
    if (!ok) return c.json({ error: "Cyber topic not found" }, 404);
    return c.json({ deleted: true, id: c.req.param("id") });
  });
  router.get("/lessons", async (c) => {
    const limit = Number(c.req.query("limit") || 100);
    const lessons = await listCyberLessons(c.env.DB, Number.isFinite(limit) ? limit : 100);
    return c.json({ lessons });
  });
  router.post("/lessons", async (c) => {
    let body;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (!body.id || !body.topic_id || !body.title || !body.published_date) {
      return c.json({ error: "Missing required lesson fields" }, 400);
    }
    const saved = await upsertCyberLesson(c.env.DB, body);
    return c.json({ lesson: saved }, 201);
  });
  return router;
}
function createCyberPublicRouter() {
  const router = new Hono3();
  router.get("/catalog", async (c) => {
    const [topics, lessons] = await Promise.all([
      listCyberTopics(c.env.DB),
      listCyberLessons(c.env.DB, 200)
    ]);
    c.header("Cache-Control", "public, max-age=120");
    return c.json({
      generated_at: (/* @__PURE__ */ new Date()).toISOString(),
      total_topics: topics.length,
      published_count: lessons.length,
      topics,
      lessons
    });
  });
  return router;
}
function createCyberMediaRouter(options = {}) {
  const router = new Hono3();
  const fetchImpl = options.fetchImpl ?? fetch;
  router.get("/:filename", async (c) => {
    const filename = c.req.param("filename");
    if (!SAFE_AUDIO_FILENAME_RE.test(filename) || filename.includes("..")) {
      return c.json({ error: "Invalid audio filename" }, 400);
    }
    const repo = (c.env.GITHUB_REPO || "JianyangQin/ai-papers-daily").trim();
    const upstreamUrl = `https://github.com/${repo}/releases/download/${DEFAULT_RELEASE_TAG}/${encodeURIComponent(
      filename
    )}`;
    const reqHeaders = new Headers({
      "User-Agent": "ai-papers-daily-cyber-media-proxy/1.0"
    });
    const rangeHeader = c.req.header("Range");
    if (rangeHeader) reqHeaders.set("Range", rangeHeader);
    const ifRange = c.req.header("If-Range");
    if (ifRange) reqHeaders.set("If-Range", ifRange);
    const upstream = await fetchImpl(upstreamUrl, {
      method: "GET",
      headers: reqHeaders,
      redirect: "follow"
    });
    if (!upstream.ok && upstream.status !== 206) {
      return c.json(
        { error: `Audio file unavailable (upstream ${upstream.status})` },
        upstream.status === 404 ? 404 : 502
      );
    }
    const resHeaders = new Headers();
    resHeaders.set("Content-Type", upstream.headers.get("Content-Type") || "audio/mpeg");
    resHeaders.set("Accept-Ranges", upstream.headers.get("Accept-Ranges") || "bytes");
    const contentLength = upstream.headers.get("Content-Length");
    if (contentLength) resHeaders.set("Content-Length", contentLength);
    const contentRange = upstream.headers.get("Content-Range");
    if (contentRange) resHeaders.set("Content-Range", contentRange);
    const etag = upstream.headers.get("ETag");
    if (etag) resHeaders.set("ETag", etag);
    resHeaders.set("Cache-Control", "public, max-age=2592000, immutable");
    resHeaders.set("Access-Control-Allow-Origin", "*");
    return new Response(upstream.body, {
      status: upstream.status,
      headers: resHeaders
    });
  });
  return router;
}

// src/services/bitable_sync.ts
var BATCH_SIZE = 100;
var MAX_LINKED_RECORDS = 500;
async function listAllRecords(feishu, appToken, tableId) {
  const records = [];
  let pageToken = "";
  while (true) {
    const query = pageToken ? `?page_size=500&page_token=${encodeURIComponent(pageToken)}` : "?page_size=500";
    const data = await feishu.bitableRequest(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records${query}`
    );
    records.push(...data.items ?? []);
    if (!data.has_more || !data.page_token) break;
    pageToken = data.page_token;
  }
  return records;
}
async function saveSyncState(db, entityType, entityId, recordId) {
  await db.prepare(
    `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(entity_type, entity_id) DO UPDATE SET
         bitable_record_id = excluded.bitable_record_id,
         last_synced_at = excluded.last_synced_at`
  ).bind(entityType, entityId, recordId, (/* @__PURE__ */ new Date()).toISOString()).run();
}
async function saveSyncStatesBatch(db, entityType, entries) {
  if (entries.length === 0) return;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const stmts = entries.map(
    (e) => db.prepare(
      `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(entity_type, entity_id) DO UPDATE SET
           bitable_record_id = excluded.bitable_record_id,
           last_synced_at = excluded.last_synced_at`
    ).bind(entityType, e.entityId, e.recordId, now)
  );
  for (let i = 0; i < stmts.length; i += 100) {
    await db.batch(stmts.slice(i, i + 100));
  }
}
async function batchUpsertRecords(db, feishu, appToken, tableId, entityType, items, counts) {
  if (items.length === 0) return;
  const { results: states } = await db.prepare("SELECT entity_id, bitable_record_id FROM sync_state WHERE entity_type = ?").bind(entityType).all();
  const stateMap = new Map(states.map((s) => [s.entity_id, s.bitable_record_id]));
  const toCreate = [];
  const toUpdate = [];
  for (const item of items) {
    const rid = item.recordId || stateMap.get(item.entityId);
    if (rid) {
      toUpdate.push({ ...item, recordId: rid });
    } else {
      toCreate.push(item);
    }
  }
  for (let i = 0; i < toUpdate.length; i += BATCH_SIZE) {
    const chunk = toUpdate.slice(i, i + BATCH_SIZE);
    try {
      await feishu.bitableRequest(
        `/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_update`,
        {
          method: "POST",
          body: JSON.stringify({
            records: chunk.map((c) => ({ record_id: c.recordId, fields: c.fields }))
          })
        }
      );
      await saveSyncStatesBatch(
        db,
        entityType,
        chunk.map((c) => ({ entityId: c.entityId, recordId: c.recordId }))
      );
      counts.updated += chunk.length;
    } catch {
      for (const c of chunk) {
        try {
          await feishu.bitableRequest(
            `/bitable/v1/apps/${appToken}/tables/${tableId}/records/${c.recordId}`,
            { method: "PUT", body: JSON.stringify({ fields: c.fields }) }
          );
          await saveSyncState(db, entityType, c.entityId, c.recordId);
          counts.updated++;
        } catch {
          toCreate.push({ entityId: c.entityId, fields: c.fields });
        }
      }
    }
  }
  for (let i = 0; i < toCreate.length; i += BATCH_SIZE) {
    const chunk = toCreate.slice(i, i + BATCH_SIZE);
    const resp = await feishu.bitableRequest(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_create`,
      {
        method: "POST",
        body: JSON.stringify({
          records: chunk.map((c) => ({ fields: c.fields }))
        })
      }
    );
    const createdRecs = resp.records ?? [];
    const createdStates = [];
    for (let j = 0; j < chunk.length; j++) {
      const rid = createdRecs[j]?.record_id;
      if (rid) {
        createdStates.push({ entityId: chunk[j].entityId, recordId: rid });
      }
      counts.created++;
    }
    await saveSyncStatesBatch(db, entityType, createdStates);
  }
}
function splitCsvField(value) {
  if (Array.isArray(value)) {
    return value.flatMap((v) => {
      if (typeof v === "string") return [v.trim()];
      if (v && typeof v === "object" && "text" in v) {
        return String(v.text ?? "").split(/[,，\n]/).map((s) => s.trim());
      }
      return [String(v).trim()];
    }).filter(Boolean);
  }
  if (typeof value !== "string") return [];
  return value.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
}
function extractLinkRecordIds(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    const ids = [];
    for (const item of value) {
      if (typeof item === "string" && item.trim()) {
        ids.push(item.trim());
      } else if (item && typeof item === "object") {
        const recIds = item.record_ids ?? item.link_record_ids;
        if (Array.isArray(recIds)) {
          for (const rid of recIds) {
            if (typeof rid === "string" && rid.trim()) ids.push(rid.trim());
          }
        }
      }
    }
    return ids;
  }
  if (typeof value === "object") {
    const recIds = value.link_record_ids ?? value.record_ids;
    if (Array.isArray(recIds)) {
      return recIds.filter((x) => typeof x === "string" && x.trim().length > 0);
    }
  }
  return [];
}
function normalizeRemoteTimestamp(value) {
  if (typeof value === "number") return new Date(value).toISOString();
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return (/* @__PURE__ */ new Date(0)).toISOString();
}
async function syncBitableAll(db, env, feishu) {
  const empty = () => ({ created: 0, updated: 0, pulled: 0 });
  const result = {
    papers: empty(),
    users: empty(),
    interests: empty(),
    watchlist: empty()
  };
  const appToken = env.FEISHU_BITABLE_APP_TOKEN;
  if (!appToken) return result;
  if (env.BITABLE_PAPERS_TABLE_ID) {
    const paperItems = [];
    let offset = 0;
    while (true) {
      const page = await queryPapersWithStats(db, { limit: 200, offset });
      if (page.length === 0) break;
      for (const p of page) {
        paperItems.push({
          entityId: p.paper_id,
          fields: {
            paper_id: p.paper_id,
            \u53D1\u5E03\u65E5\u671F: p.published_date,
            \u7814\u7A76\u65B9\u5411: p.topic,
            \u4E2D\u6587\u6807\u9898: p.title_zh,
            \u6765\u6E90: p.source_type === "manual" ? "\u4EBA\u5DE5\u63D0\u4EA4" : "\u81EA\u52A8\u7CBE\u9009",
            \u9605\u8BFB\u94FE\u63A5: p.site_url,
            \u6D4F\u89C8\u4EBA\u6570: p.open_users,
            \u7CBE\u8BFB\u4EBA\u6570: p.finish_users,
            \u63A8\u8350\u6570: p.upvotes
          }
        });
      }
      if (page.length < 200) break;
      offset += 200;
    }
    await batchUpsertRecords(
      db,
      feishu,
      appToken,
      env.BITABLE_PAPERS_TABLE_ID,
      "paper",
      paperItems,
      result.papers
    );
  }
  if (env.BITABLE_USERS_TABLE_ID) {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1e3).toISOString();
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1e3).toISOString();
    const { results: userRows } = await db.prepare(
      `SELECT
           r.open_id,
           COALESCE(u.name, r.open_id) AS name,
           SUM(CASE WHEN r.event_type = 'open' AND r.first_at >= ? THEN 1 ELSE 0 END) AS week_open,
           SUM(CASE WHEN r.event_type = 'finish' AND r.first_at >= ? THEN 1 ELSE 0 END) AS week_finish,
           SUM(CASE WHEN r.event_type = 'open' AND r.first_at >= ? THEN 1 ELSE 0 END) AS month_open,
           SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END) AS total_open,
           MAX(r.last_at) AS last_active_at
         FROM read_events r
         LEFT JOIN users u ON u.open_id = r.open_id
         WHERE r.open_id != 'anonymous'
         GROUP BY r.open_id`
    ).bind(weekAgo, weekAgo, monthAgo).all();
    const userItems = [];
    for (const u of userRows) {
      const fav = await db.prepare(
        `SELECT p.topic, COUNT(*) AS cnt
           FROM read_events r JOIN papers p ON p.paper_id = r.paper_id
           WHERE r.open_id = ?
           GROUP BY p.topic ORDER BY cnt DESC LIMIT 1`
      ).bind(u.open_id).first();
      userItems.push({
        entityId: u.open_id,
        fields: {
          open_id: u.open_id,
          \u6210\u5458\u59D3\u540D: u.name,
          \u672C\u5468\u6D4F\u89C8: Number(u.week_open ?? 0),
          \u672C\u5468\u7CBE\u8BFB: Number(u.week_finish ?? 0),
          \u672C\u6708\u7D2F\u8BA1: Number(u.month_open ?? 0),
          \u5386\u53F2\u7D2F\u8BA1: Number(u.total_open ?? 0),
          \u6700\u8FD1\u9605\u8BFB\u65F6\u95F4: u.last_active_at,
          \u6700\u5E38\u770B\u65B9\u5411: fav?.topic ?? "\u6682\u65E0"
        }
      });
    }
    await batchUpsertRecords(
      db,
      feishu,
      appToken,
      env.BITABLE_USERS_TABLE_ID,
      "user_stat",
      userItems,
      result.users
    );
  }
  const interestRecords = env.BITABLE_INTERESTS_TABLE_ID ? await listAllRecords(feishu, appToken, env.BITABLE_INTERESTS_TABLE_ID) : [];
  const interestNameByRecId = /* @__PURE__ */ new Map();
  for (const ir of interestRecords) {
    const nm = String(ir.fields["\u540D\u79F0"] ?? "").trim();
    if (nm) interestNameByRecId.set(ir.record_id, nm);
  }
  if (env.BITABLE_WATCHLIST_TABLE_ID) {
    const remoteRecords = await listAllRecords(feishu, appToken, env.BITABLE_WATCHLIST_TABLE_ID);
    const { results: localRows } = await db.prepare("SELECT * FROM tracked_entities").all();
    const localMap = new Map(localRows.map((r) => [r.id, r]));
    const remoteById = /* @__PURE__ */ new Map();
    const watchlistWrites = [];
    for (const rec of remoteRecords) {
      const name = String(rec.fields["\u82F1\u6587\u5339\u914D\u540D"] ?? "").trim();
      const displayName = String(rec.fields["\u5C55\u793A\u540D\u79F0"] ?? name).trim();
      if (!name) continue;
      const kindRaw = String(rec.fields["\u7C7B\u578B"] ?? "author").trim().toLowerCase();
      const kind = kindRaw === "affiliation" || kindRaw === "org" || kindRaw === "\u673A\u6784" ? "affiliation" : "author";
      let id = String(rec.fields["id"] ?? "").trim();
      const missingRemoteId = !id;
      if (missingRemoteId) {
        const prefix = kind === "affiliation" ? "org" : "author";
        id = `${prefix}-${slugifyInterestId(name)}`;
      }
      const remoteUpdated = normalizeRemoteTimestamp(rec.fields["\u66F4\u65B0\u65F6\u95F4"]);
      const local = localMap.get(id);
      const statusRaw = String(rec.fields["\u72B6\u6001"] ?? "active").trim().toLowerCase();
      const remoteStatus = statusRaw === "disabled" ? "disabled" : "active";
      const sourceRaw = String(rec.fields["\u6765\u6E90"] ?? "manual").trim().toLowerCase();
      const remoteSource = sourceRaw === "preset" ? "preset" : "manual";
      const selectTopics = splitCsvField(rec.fields["\u6240\u5C5E\u9886\u57DF"]);
      const linkedTopics = extractLinkRecordIds(rec.fields["\u5173\u8054\u9886\u57DF\u65B9\u5411"]).map((rid) => interestNameByRecId.get(rid) ?? "").filter(Boolean);
      const topics = Array.from(/* @__PURE__ */ new Set([...selectTopics, ...linkedTopics]));
      const aliases = splitCsvField(rec.fields["\u522B\u540D"]);
      const affiliation = String(rec.fields["\u6240\u5C5E\u5355\u4F4D"] ?? "").trim();
      const defaultBoost = kind === "affiliation" ? 1.2 : 2.5;
      const boost = Number(rec.fields["\u52A0\u6743\u5206"] ?? defaultBoost) || defaultBoost;
      const effectiveUpdated = Date.parse(remoteUpdated) > 0 ? remoteUpdated : (/* @__PURE__ */ new Date()).toISOString();
      remoteById.set(id, {
        record_id: rec.record_id,
        fields: { ...rec.fields, id, \u66F4\u65B0\u65F6\u95F4: effectiveUpdated }
      });
      if (!local || Date.parse(remoteUpdated) > Date.parse(local.updated_at)) {
        await db.prepare(
          `INSERT INTO tracked_entities (
               id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               kind = excluded.kind,
               name = excluded.name,
               display_name = excluded.display_name,
               aliases_json = excluded.aliases_json,
               affiliation = excluded.affiliation,
               topics_json = excluded.topics_json,
               boost = excluded.boost,
               status = excluded.status,
               source = excluded.source,
               updated_at = excluded.updated_at`
        ).bind(
          id,
          kind,
          name,
          displayName || name,
          JSON.stringify(aliases),
          affiliation,
          JSON.stringify(topics),
          boost,
          remoteStatus,
          remoteSource,
          effectiveUpdated
        ).run();
        result.watchlist.pulled++;
        if (missingRemoteId) {
          watchlistWrites.push({
            entityId: id,
            recordId: rec.record_id,
            fields: { id, \u66F4\u65B0\u65F6\u95F4: effectiveUpdated }
          });
        } else {
          await saveSyncState(db, "watchlist", id, rec.record_id);
        }
      }
    }
    const { results: refreshedWatchlist } = await db.prepare("SELECT * FROM tracked_entities").all();
    const alreadyQueuedWatch = new Set(watchlistWrites.map((w) => w.entityId));
    for (const row of refreshedWatchlist) {
      if (alreadyQueuedWatch.has(row.id)) continue;
      const dto = serializeTrackedEntity(row);
      const remote = remoteById.get(dto.id);
      const remoteUpdated = remote ? normalizeRemoteTimestamp(remote.fields["\u66F4\u65B0\u65F6\u95F4"]) : "";
      const remoteSelectTopics = remote ? splitCsvField(remote.fields["\u6240\u5C5E\u9886\u57DF"]) : [];
      const topicsMissingOnRemote = dto.topics.length > 0 && JSON.stringify([...dto.topics].sort()) !== JSON.stringify([...remoteSelectTopics].sort());
      if (!remote || Date.parse(dto.updated_at) > Date.parse(remoteUpdated) || topicsMissingOnRemote) {
        watchlistWrites.push({
          entityId: dto.id,
          recordId: remote?.record_id,
          fields: {
            id: dto.id,
            \u7C7B\u578B: dto.kind,
            \u82F1\u6587\u5339\u914D\u540D: dto.name,
            \u5C55\u793A\u540D\u79F0: dto.display_name,
            \u6240\u5C5E\u9886\u57DF: dto.topics,
            \u6240\u5C5E\u5355\u4F4D: dto.affiliation,
            \u522B\u540D: dto.aliases.join(","),
            \u52A0\u6743\u5206: dto.boost,
            \u72B6\u6001: dto.status,
            \u6765\u6E90: dto.source,
            \u66F4\u65B0\u65F6\u95F4: dto.updated_at
          }
        });
      }
    }
    await batchUpsertRecords(
      db,
      feishu,
      appToken,
      env.BITABLE_WATCHLIST_TABLE_ID,
      "watchlist",
      watchlistWrites,
      result.watchlist
    );
  }
  const { results: watchStateRows } = await db.prepare("SELECT entity_id, bitable_record_id FROM sync_state WHERE entity_type = 'watchlist'").all();
  const watchRecIdByEntityId = new Map(watchStateRows.map((s) => [s.entity_id, s.bitable_record_id]));
  const { results: activeWatchRows } = await db.prepare("SELECT * FROM tracked_entities WHERE status = 'active' ORDER BY kind ASC, boost DESC, name ASC").all();
  const expertRecIdsByTopic = /* @__PURE__ */ new Map();
  for (const row of activeWatchRows) {
    const dto = serializeTrackedEntity(row);
    const recId = watchRecIdByEntityId.get(dto.id);
    if (!recId) continue;
    for (const topic of dto.topics) {
      const key = topic.trim().toLowerCase();
      if (!key) continue;
      const list = expertRecIdsByTopic.get(key) ?? [];
      if (!list.includes(recId)) {
        list.push(recId);
      }
      expertRecIdsByTopic.set(key, list);
    }
  }
  if (env.BITABLE_INTERESTS_TABLE_ID) {
    const remoteRecords = interestRecords;
    const { results: localRows } = await db.prepare("SELECT * FROM interests").all();
    const localMap = new Map(localRows.map((r) => [r.id, r]));
    const remoteById = /* @__PURE__ */ new Map();
    const interestWrites = [];
    for (const rec of remoteRecords) {
      const name = String(rec.fields["\u540D\u79F0"] ?? "").trim();
      if (!name) continue;
      let id = String(rec.fields["id"] ?? "").trim();
      const missingRemoteId = !id;
      if (missingRemoteId) {
        id = slugifyInterestId(name);
      }
      const remoteUpdated = normalizeRemoteTimestamp(rec.fields["\u66F4\u65B0\u65F6\u95F4"]);
      const local = localMap.get(id);
      const remoteStatusRaw = String(rec.fields["\u72B6\u6001"] ?? "active").trim();
      const remoteStatus = remoteStatusRaw === "disabled" || remoteStatusRaw === "suggested" ? remoteStatusRaw : "active";
      const remoteSourceRaw = String(rec.fields["\u6765\u6E90"] ?? "manual").trim();
      const remoteSource = remoteSourceRaw === "preset" || remoteSourceRaw === "auto" ? remoteSourceRaw : "manual";
      const categories = splitCsvField(rec.fields["arXiv\u5206\u7C7B"]);
      const keywords = splitCsvField(rec.fields["\u5173\u952E\u8BCD"]);
      const weight = Number(rec.fields["\u6743\u91CD"] ?? 1) || 1;
      const effectiveUpdated = Date.parse(remoteUpdated) > 0 ? remoteUpdated : (/* @__PURE__ */ new Date()).toISOString();
      remoteById.set(id, {
        record_id: rec.record_id,
        fields: { ...rec.fields, id, \u66F4\u65B0\u65F6\u95F4: effectiveUpdated }
      });
      if (!local || Date.parse(remoteUpdated) > Date.parse(local.updated_at)) {
        await db.prepare(
          `INSERT INTO interests (id, name, categories_json, keywords_json, weight, status, source, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               categories_json = excluded.categories_json,
               keywords_json = excluded.keywords_json,
               weight = excluded.weight,
               status = excluded.status,
               source = excluded.source,
               updated_at = excluded.updated_at`
        ).bind(
          id,
          name,
          JSON.stringify(categories.length ? categories : ["cs.AI"]),
          JSON.stringify(keywords),
          weight,
          remoteStatus,
          remoteSource,
          effectiveUpdated
        ).run();
        result.interests.pulled++;
        if (missingRemoteId) {
          interestWrites.push({
            entityId: id,
            recordId: rec.record_id,
            fields: { id, \u66F4\u65B0\u65F6\u95F4: effectiveUpdated }
          });
        } else {
          await saveSyncState(db, "interest", id, rec.record_id);
        }
      }
    }
    const { results: refreshedLocal } = await db.prepare("SELECT * FROM interests").all();
    const alreadyQueued = new Set(interestWrites.map((w) => w.entityId));
    for (const row of refreshedLocal) {
      if (alreadyQueued.has(row.id)) continue;
      const dto = serializeInterest(row);
      const remote = remoteById.get(dto.id);
      const remoteUpdated = remote ? normalizeRemoteTimestamp(remote.fields["\u66F4\u65B0\u65F6\u95F4"]) : "";
      const linkedRecIds = Array.from(
        /* @__PURE__ */ new Set([
          ...expertRecIdsByTopic.get(dto.name.trim().toLowerCase()) ?? [],
          ...expertRecIdsByTopic.get(dto.id.trim().toLowerCase()) ?? []
        ])
      ).slice(0, MAX_LINKED_RECORDS);
      const remoteLinkedRecIds = remote ? extractLinkRecordIds(remote.fields["\u5173\u6CE8\u4E13\u5BB6\u4E0E\u673A\u6784"]) : [];
      const linksChanged = JSON.stringify([...linkedRecIds].sort()) !== JSON.stringify([...remoteLinkedRecIds].sort());
      if (!remote || Date.parse(dto.updated_at) > Date.parse(remoteUpdated) || linksChanged) {
        const fields = {
          id: dto.id,
          \u540D\u79F0: dto.name,
          arXiv\u5206\u7C7B: dto.categories.join(","),
          \u5173\u952E\u8BCD: dto.keywords.join(","),
          \u6743\u91CD: dto.weight,
          \u72B6\u6001: dto.status,
          \u6765\u6E90: dto.source,
          \u66F4\u65B0\u65F6\u95F4: dto.updated_at
        };
        if (linkedRecIds.length > 0 || remoteLinkedRecIds.length > 0) {
          fields["\u5173\u6CE8\u4E13\u5BB6\u4E0E\u673A\u6784"] = linkedRecIds;
        }
        interestWrites.push({
          entityId: dto.id,
          recordId: remote?.record_id,
          fields
        });
      }
    }
    await batchUpsertRecords(
      db,
      feishu,
      appToken,
      env.BITABLE_INTERESTS_TABLE_ID,
      "interest",
      interestWrites,
      result.interests
    );
  }
  let intel;
  if (env.BITABLE_INTEL_SOURCES_TABLE_ID || env.BITABLE_INTEL_GRANTS_TABLE_ID) {
    intel = await syncIntelBitableTables(db, env, feishu);
  }
  return intel ? { ...result, intel } : result;
}

// src/index.ts
function createApp(options = {}) {
  const app2 = new Hono3();
  const fetchImpl = options.fetchImpl;
  app2.get("/health", (c) => c.json({ ok: true }));
  app2.route("/", createRedirectRouter(options));
  app2.route("/public/intel", createIntelPublicRouter());
  app2.route("/public/cyber", createCyberPublicRouter());
  app2.route("/media/cyber", createCyberMediaRouter(options));
  app2.route("/feishu/card", createFeishuCardRouter(options));
  app2.route("/feishu/event", createFeishuEventRouter(options));
  app2.use("/api/*", requireBearerAuth);
  app2.get("/api/ping", (c) => c.json({ ok: true }));
  app2.route("/api/interests", createInterestsRouter());
  app2.route("/api/watchlist", createWatchlistRouter());
  app2.route("/api/candidates", createCandidatesRouter(options));
  app2.route("/api/papers", createPapersRouter(options));
  app2.route("/api/stats", createStatsRouter());
  app2.route(
    "/api/intel",
    createIntelItemsRouter({ ...options, onNewHighGrants: notifyHighPriorityGrants })
  );
  app2.route("/api/cyber", createCyberApiRouter());
  app2.post("/api/sync/bitable", async (c) => {
    try {
      const feishu = new FeishuClient(c.env, fetchImpl);
      const counts = await syncBitableAll(c.env.DB, c.env, feishu);
      return c.json(counts);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        500
      );
    }
  });
  return app2;
}
async function handleScheduled(cron, env, fetchImpl) {
  if (cron === "0 0 * * *") {
    await triggerGithubWorkflow(env, "daily-papers.yml", {}, fetchImpl);
    return;
  }
  if (cron === "15 */2 * * *") {
    await triggerGithubWorkflow(env, "daily-threat-intel.yml", {}, fetchImpl);
    return;
  }
  const feishu = new FeishuClient(env, fetchImpl);
  if (cron === "0 10 * * 5") {
    const lb = await getLeaderboard(env.DB, "week");
    const { results: suggestedRows } = await env.DB.prepare(
      "SELECT * FROM interests WHERE status = 'suggested'"
    ).all();
    const card = buildWeeklyLeaderboardCard(
      lb,
      suggestedRows.map(serializeInterest),
      env.SITE_BASE_URL
    );
    if (env.FEISHU_CHAT_ID) {
      await feishu.sendCardMessage(env.FEISHU_CHAT_ID, card);
    }
    return;
  }
  await syncBitableAll(env.DB, env, feishu);
}
var defaultApp = createApp();
var src_default = {
  fetch: defaultApp.fetch,
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(handleScheduled(controller.cron, env));
  }
};

// src/pages_entry.ts
var app = createApp();
var DYNAMIC_PREFIXES = ["/health", "/r/", "/oauth/", "/feishu/", "/api/", "/public/", "/media/"];
var pages_entry_default = {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const isDynamic = pathname === "/health" || DYNAMIC_PREFIXES.some((prefix) => prefix !== "/health" && pathname.startsWith(prefix));
    if (isDynamic) {
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  }
};
export {
  pages_entry_default as default
};
