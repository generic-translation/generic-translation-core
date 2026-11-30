import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BASE_URL, hashSourceSync, GenericTranslation, GenericTranslationApiError, type Job } from "../src";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
}

function fakeFetch(handler: (call: Call, index: number) => { status?: number; json?: unknown; text?: string } | Promise<never>) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const res = await handler(call, calls.length - 1);
    const text = res.text ?? (res.json === undefined ? "" : JSON.stringify(res.json));
    return new Response(res.status === 204 ? null : text, { status: res.status ?? 200 });
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const job = (over: Partial<Job> = {}): Job => ({
  id: "job_1",
  projectId: "prj_1",
  type: "entries",
  status: "running",
  total: 10,
  completed: 0,
  failed: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Generic Translation constructor", () => {
  it("uses defaults", () => {
    const client = new GenericTranslation();
    expect(client.baseUrl).toBe(DEFAULT_BASE_URL);
    expect(client.projectId).toBeUndefined();
  });

  it("reads the environment", async () => {
    vi.stubEnv("GENERIC_TRANSLATION_PROJECT_ID", "prj_env");
    vi.stubEnv("GENERIC_TRANSLATION_API_KEY", "gt-api-env");
    vi.stubEnv("GENERIC_TRANSLATION_API_URL", "https://env.example/");
    const { fetch, calls } = fakeFetch(() => ({ json: {} }));
    const client = new GenericTranslation({ fetch });
    expect(client.projectId).toBe("prj_env");
    expect(client.baseUrl).toBe("https://env.example");
    await client.getProject();
    expect(calls[0]!.url).toBe("https://env.example/v1/projects/prj_env");
    expect(calls[0]!.headers.authorization).toBe("Bearer gt-api-env");
  });

  it("prefers explicit options over the environment", async () => {
    vi.stubEnv("GENERIC_TRANSLATION_PROJECT_ID", "prj_env");
    vi.stubEnv("GENERIC_TRANSLATION_API_KEY", "gt-api-env");
    vi.stubEnv("GENERIC_TRANSLATION_API_URL", "https://env.example");
    const { fetch, calls } = fakeFetch(() => ({ json: {} }));
    await new GenericTranslation({ fetch, projectId: "prj_opt", apiKey: "gt-api-opt", baseUrl: "https://opt.example//" }).getProject();
    expect(calls[0]!.url).toBe("https://opt.example/v1/projects/prj_opt");
    expect(calls[0]!.headers.authorization).toBe("Bearer gt-api-opt");
  });

  it("works when process does not exist", async () => {
    vi.stubGlobal("process", undefined);
    const { fetch, calls } = fakeFetch(() => ({ json: {} }));
    const client = new GenericTranslation({ fetch });
    expect(client.baseUrl).toBe(DEFAULT_BASE_URL);
    await client.getProject();
    expect(calls[0]!.url).toBe(`${DEFAULT_BASE_URL}/v1/projects/current`);
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it("uses global fetch when none is injected", async () => {
    const { fetch, calls } = fakeFetch(() => ({ json: { id: "prj_1" } }));
    vi.stubGlobal("fetch", fetch);
    await expect(new GenericTranslation({ projectId: "prj_1", apiKey: "k" }).getProject()).resolves.toEqual({ id: "prj_1" });
    expect(calls).toHaveLength(1);
  });
});

describe("Generic Translation requests", () => {
  const setup = (handler: Parameters<typeof fakeFetch>[0], opts: ConstructorParameters<typeof GenericTranslation>[0] = {}) => {
    const fake = fakeFetch(handler);
    const client = new GenericTranslation({ projectId: "prj_1", apiKey: "gt-api-secret", baseUrl: "https://api.test", fetch: fake.fetch, ...opts });
    return { client, calls: fake.calls };
  };

  it("uses the literal `current` when no project id is set", async () => {
    vi.stubEnv("GENERIC_TRANSLATION_PROJECT_ID", "");
    const fake = fakeFetch(() => ({ json: [] }));
    await new GenericTranslation({ apiKey: "k", baseUrl: "https://api.test", fetch: fake.fetch }).listFiles();
    expect(fake.calls[0]!.url).toBe("https://api.test/v1/projects/current/files");
  });

  it("translate posts one request and returns its result", async () => {
    const { client, calls } = setup(() => ({
      json: { results: [{ hash: "h1", success: true, translation: "Hola {name}", cached: false }] },
    }));
    const res = await client.translate("Hello {name}", "es", { context: "greeting", id: "home.hello" });
    expect(res).toEqual({ success: true, translation: "Hola {name}", hash: "h1" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      url: "https://api.test/v1/projects/prj_1/translate",
      method: "POST",
      body: { targetLocale: "es", requests: [{ source: "Hello {name}", context: "greeting", id: "home.hello" }] },
    });
    expect(calls[0]!.headers.authorization).toBe("Bearer gt-api-secret");
    expect(calls[0]!.headers["content-type"]).toBe("application/json");
    expect(calls[0]!.body).not.toHaveProperty("sourceLocale");
  });

  it("translate surfaces per-item failures without throwing", async () => {
    const { client } = setup(() => ({ json: { results: [{ hash: "h1", success: false, cached: false, error: "model refused" }] } }));
    expect(await client.translate("x", "es")).toEqual({ success: false, hash: "h1", error: "model refused" });
  });

  it("translate copes with an empty result list", async () => {
    const { client } = setup(() => ({ json: { results: [] } }));
    const res = await client.translate("x", "es", { context: "c" });
    expect(res.success).toBe(false);
    expect(res.hash).toBe(hashSourceSync({ source: "x", context: "c" }));
  });

  it("translateMany chunks by 50 and preserves order", async () => {
    const { client, calls } = setup((call) => ({
      json: { results: call.body.requests.map((r: { source: string }) => ({ hash: r.source, success: true, translation: r.source.toUpperCase(), cached: true })) },
    }));
    const requests = Array.from({ length: 120 }, (_, i) => ({ source: `s${i}` }));
    const results = await client.translateMany(requests, "fr");
    expect(calls.map((c) => c.body.requests.length)).toEqual([50, 50, 20]);
    expect(calls.every((c) => c.body.targetLocale === "fr")).toBe(true);
    expect(results).toHaveLength(120);
    expect(results[0]).toEqual({ hash: "s0", success: true, translation: "S0", cached: true });
    expect(results[119]!.hash).toBe("s119");
  });

  it("translateMany makes no request for an empty list and rejects malformed bodies", async () => {
    const { client, calls } = setup(() => ({ json: { nope: true } }));
    expect(await client.translateMany([], "fr")).toEqual([]);
    expect(calls).toHaveLength(0);
    await expect(client.translateMany([{ source: "a" }], "fr")).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("adds the configured sourceLocale unless the body sets one", async () => {
    const { client, calls } = setup(() => ({ json: { results: [], jobId: "job_1", total: 0, cached: 0, fileId: "fil_1" } }), { sourceLocale: "en-GB" });
    await client.translateMany([{ source: "a" }], "fr");
    await client.submitEntries({ entries: [{ source: "a" }] });
    await client.submitEntries({ entries: [{ source: "a" }], sourceLocale: "de" });
    await client.uploadFile({ fileName: "a.json", fileFormat: "json", content: "{}" });
    expect(calls.map((c) => c.body.sourceLocale)).toEqual(["en-GB", "en-GB", "de", "en-GB"]);
  });

  it("submitEntries posts the body as given", async () => {
    const { client, calls } = setup(() => ({ json: { jobId: "job_9", total: 4, cached: 1 } }));
    const body = { locales: ["es", "fr"], branch: "dev", force: true, entries: [{ source: "Hi", context: "c", id: "x", hash: "h" }] };
    expect(await client.submitEntries(body)).toEqual({ jobId: "job_9", total: 4, cached: 1 });
    expect(calls[0]).toMatchObject({ url: "https://api.test/v1/projects/prj_1/entries", method: "POST", body });
  });

  it("getJob hits the project-less job route", async () => {
    const { client, calls } = setup(() => ({ json: job({ id: "job a/b" }) }));
    expect((await client.getJob("job a/b")).id).toBe("job a/b");
    expect(calls[0]).toMatchObject({ url: "https://api.test/v1/jobs/job%20a%2Fb", method: "GET", body: undefined });
    expect(calls[0]!.headers["content-type"]).toBeUndefined();
  });

  it("waitForJob polls until completion and reports progress", async () => {
    const states = [job({ status: "queued" }), job({ completed: 5 }), job({ status: "completed", completed: 10 })];
    const { client, calls } = setup((_call, i) => ({ json: states[i] }));
    const progress: number[] = [];
    const done = await client.waitForJob("job_1", { intervalMs: 1, onProgress: (j) => progress.push(j.completed) });
    expect(done.status).toBe("completed");
    expect(calls).toHaveLength(3);
    expect(progress).toEqual([0, 5, 10]);
  });

  it("waitForJob resolves with failed jobs", async () => {
    const { client } = setup(() => ({ json: job({ status: "failed", error: "boom" }) }));
    await expect(client.waitForJob("job_1")).resolves.toMatchObject({ status: "failed", error: "boom" });
  });

  it("waitForJob times out", async () => {
    const { client, calls } = setup(() => ({ json: job() }));
    const err = await client.waitForJob("job_1", { timeoutMs: 20, intervalMs: 5 }).catch((e) => e);
    expect(err).toBeInstanceOf(GenericTranslationApiError);
    expect(err).toMatchObject({ status: 0, code: "timeout" });
    expect(calls.length).toBeGreaterThan(1);
  });

  it("waitForJob waits intervalMs between polls", async () => {
    vi.useFakeTimers();
    const states = [job(), job({ status: "completed" })];
    const { client, calls } = setup((_call, i) => ({ json: states[i] }));
    const promise = client.waitForJob("job_1", { intervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toMatchObject({ status: "completed" });
    expect(calls).toHaveLength(2);
  });

  it("getTranslations supports branches and encodes the locale", async () => {
    const { client, calls } = setup(() => ({ json: { abc: "Hola" } }));
    expect(await client.getTranslations("es")).toEqual({ abc: "Hola" });
    await client.getTranslations("zh-Hant", { branch: "feature/x y" });
    expect(calls[0]!.url).toBe("https://api.test/v1/projects/prj_1/translations/es");
    expect(calls[1]!.url).toBe("https://api.test/v1/projects/prj_1/translations/zh-Hant?branch=feature%2Fx%20y");
  });

  it("fetchCdn sends no credentials", async () => {
    const { client, calls } = setup(() => ({ json: { abc: "Bonjour" } }));
    expect(await client.fetchCdn("fr")).toEqual({ abc: "Bonjour" });
    expect(calls[0]!.url).toBe("https://api.test/cdn/prj_1/fr.json");
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it("fetchCdn needs a project id", async () => {
    vi.stubEnv("GENERIC_TRANSLATION_PROJECT_ID", "");
    const fake = fakeFetch(() => ({ json: {} }));
    await expect(new GenericTranslation({ fetch: fake.fetch }).fetchCdn("fr")).rejects.toBeInstanceOf(GenericTranslationApiError);
    expect(fake.calls).toHaveLength(0);
  });

  it("publish posts optional locales", async () => {
    const { client, calls } = setup(() => ({ json: { published: ["es"], version: 3 } }));
    expect((await client.publish()).published).toEqual(["es"]);
    await client.publish({ locales: ["es"] });
    expect(calls[0]).toMatchObject({ url: "https://api.test/v1/projects/prj_1/publish", method: "POST", body: {} });
    expect(calls[1]!.body).toEqual({ locales: ["es"] });
  });

  it("uploadFile, listFiles and downloadFile use the file routes", async () => {
    const { client, calls } = setup((call) => {
      if (call.method === "POST") return { json: { fileId: "fil_1", jobId: "job_2" } };
      if (call.url.includes("/content")) return { json: { status: "ready", content: "hola", fileName: "a.md" } };
      return { json: [{ id: "fil_1", fileName: "a.md", fileFormat: "md", locales: [{ locale: "es", status: "ready" }], createdAt: "", updatedAt: "" }] };
    });
    expect(await client.uploadFile({ fileName: "a.md", fileFormat: "md", content: "# hi", locales: ["es"] })).toEqual({ fileId: "fil_1", jobId: "job_2" });
    expect((await client.listFiles())[0]!.id).toBe("fil_1");
    expect(await client.downloadFile("fil_1", "es")).toEqual({ status: "ready", content: "hola", fileName: "a.md" });
    expect(calls[0]).toMatchObject({
      url: "https://api.test/v1/projects/prj_1/files",
      method: "POST",
      body: { fileName: "a.md", fileFormat: "md", content: "# hi", locales: ["es"] },
    });
    expect(calls[1]).toMatchObject({ url: "https://api.test/v1/projects/prj_1/files", method: "GET" });
    expect(calls[2]).toMatchObject({ url: "https://api.test/v1/projects/prj_1/files/fil_1/content?locale=es", method: "GET" });
  });

  it("getProject returns the project", async () => {
    const project = { id: "prj_1", orgId: "org_1", name: "Site", defaultLocale: "en", locales: ["es"], cdnEnabled: true, requiresReview: false, model: "m", createdAt: "", updatedAt: "" };
    const { client, calls } = setup(() => ({ json: project }));
    expect(await client.getProject()).toEqual(project);
    expect(calls[0]!.url).toBe("https://api.test/v1/projects/prj_1");
  });
});

describe("Generic Translation errors", () => {
  const client = (handler: Parameters<typeof fakeFetch>[0]) =>
    new GenericTranslation({ projectId: "prj_1", apiKey: "k", baseUrl: "https://api.test", fetch: fakeFetch(handler).fetch });

  it("throws GenericTranslationApiError with status and code from the body", async () => {
    const err = await client(() => ({ status: 403, json: { error: "Key lacks files:read", code: "permission_missing" } }))
      .listFiles()
      .catch((e) => e);
    expect(err).toBeInstanceOf(GenericTranslationApiError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("GenericTranslationApiError");
    expect(err.status).toBe(403);
    expect(err.code).toBe("permission_missing");
    expect(err.message).toBe("Key lacks files:read");
  });

  it.each([
    [400, "invalid_request"],
    [401, "unauthenticated"],
    [403, "permission_missing"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [500, "internal"],
    [503, "internal"],
    [418, "invalid_request"],
  ])("derives a code for a bodiless %i", async (status, code) => {
    const err = await client(() => ({ status, text: "<html>oops</html>" })).getProject().catch((e) => e);
    expect(err).toMatchObject({ status, code });
    expect(err.message).toContain(String(status));
  });

  it("wraps network failures", async () => {
    const err = await client(() => Promise.reject(new TypeError("fetch failed"))).getProject().catch((e) => e);
    expect(err).toBeInstanceOf(GenericTranslationApiError);
    expect(err).toMatchObject({ status: 0, code: "network_error" });
    expect(err.message).toContain("fetch failed");
  });

  it("rejects a 2xx that is not JSON", async () => {
    await expect(client(() => ({ text: "<html>" })).getProject()).rejects.toMatchObject({ status: 200, code: "invalid_response" });
  });

  it("tolerates an empty 2xx body", async () => {
    await expect(client(() => ({ status: 204, text: "" })).getProject()).resolves.toBeUndefined();
  });

  it("does not leak the API key in error messages", async () => {
    const c = new GenericTranslation({ projectId: "p", apiKey: "gt-api-TOPSECRET", baseUrl: "https://api.test", fetch: fakeFetch(() => ({ status: 500 })).fetch });
    const err = await c.getProject().catch((e) => e);
    expect(String(err.message)).not.toContain("TOPSECRET");
  });
});
