import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  on: vi.fn(),
  catch: vi.fn(),
  queue: { getJobs: vi.fn(), add: vi.fn() },
  redis: { incr: vi.fn(), pexpire: vi.fn() },
  pool: { query: vi.fn() },
}));

vi.mock("grammy", async (importOriginal) => ({
  ...await importOriginal<typeof import("grammy")>(),
  Bot: vi.fn(function () { return { on: mocks.on, catch: mocks.catch }; }),
}));
vi.mock("bullmq", () => ({ Queue: vi.fn(function () { return mocks.queue; }), QueueEvents: vi.fn() }));
vi.mock("ioredis", () => ({ default: vi.fn(function () { return mocks.redis; }) }));
vi.mock("fastify", () => ({ default: vi.fn(() => ({})) }));
vi.mock("undici", () => ({ ProxyAgent: vi.fn(), setGlobalDispatcher: vi.fn() }));
vi.mock("../db", () => ({
  // Keep startup parked before HTTP, Telegram or retention side effects.
  initDB: () => new Promise<void>(() => {}),
  startJobsRetentionSchedule: vi.fn(),
  pool: mocks.pool,
}));
vi.mock("../admin", () => ({ isAdmin: () => false, handleAdminCommand: async () => false }));
vi.mock("../config", () => ({
  token: "synthetic-token",
  redisUrl: "redis://synthetic",
  queueName: "synthetic",
  sizeLimitMB: 50,
  adminChatId: null,
}));

const url = (id: number) => `https://tiktok.com/@synthetic/video/${id}`;

function context(text: string) {
  let replyId = 100;
  return {
    message: { text, message_id: 7, from: { id: 1 } },
    chat: { id: 1 },
    reply: vi.fn(async () => ({ message_id: replyId++ })),
    api: { editMessageText: vi.fn(async () => true) },
  };
}

describe("message queue submission", () => {
  let handleMessage: (ctx: ReturnType<typeof context>) => Promise<void>;
  let logs: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("RATE_LIMIT_PER_MINUTE", "10");
    vi.stubEnv("HTTP_PROXY", "");
    vi.stubEnv("HTTPS_PROXY", "http://synthetic-user:synthetic-password@proxy.invalid:8080");
    logs = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.redis.incr.mockResolvedValue(1);
    mocks.redis.pexpire.mockResolvedValue(1);
    mocks.queue.getJobs.mockResolvedValue([]);
    mocks.queue.add.mockReset().mockResolvedValue({ id: "synthetic-job" });
    mocks.pool.query.mockResolvedValue({ rows: [{ avg: null }] });
    await import("../index");
    handleMessage = mocks.on.mock.calls.find(([filter]) => filter === "message:text")![1];
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(["waiting", "active", "delayed"])("does not enqueue a %s duplicate", async (state) => {
    mocks.queue.getJobs.mockImplementation(async (states: string[]) => states.includes(state)
      ? [{ data: { chatId: 1, url: url(1) } }]
      : []);
    const ctx = context(url(1));

    await handleMessage(ctx);

    expect(mocks.queue.add).not.toHaveBeenCalled();
    expect(ctx.reply).toHaveBeenCalledWith("⏳ Эта ссылка уже в очереди.", expect.anything());
  });

  it("allows the same URL for a different chat", async () => {
    mocks.queue.getJobs.mockResolvedValue([{ data: { chatId: 2, url: url(1) } }]);

    await handleMessage(context(url(1)));

    expect(mocks.queue.add).toHaveBeenCalledOnce();
  });

  it("replaces the processing acknowledgement when enqueueing fails", async () => {
    mocks.queue.add.mockRejectedValueOnce(new Error("synthetic Redis write failure"));
    const ctx = context(url(1));

    await expect(handleMessage(ctx)).resolves.toBeUndefined();

    expect(ctx.api.editMessageText).toHaveBeenCalledWith(1, 100, expect.stringContaining("Не удалось подтвердить добавление"));
    expect(ctx.reply).toHaveBeenCalledOnce();
  });

  it("keeps successful batch items, continues after failure and reports the real added count", async () => {
    mocks.queue.getJobs.mockResolvedValue([{ data: { chatId: 1, url: url(4) } }]);
    mocks.queue.add.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("synthetic failure")).mockResolvedValueOnce({});
    const ctx = context([1, 2, 3, 4].map(url).join(" "));

    await handleMessage(ctx);

    expect(mocks.queue.add).toHaveBeenCalledTimes(3);
    expect(ctx.api.editMessageText).toHaveBeenCalledOnce();
    expect(ctx.api.editMessageText).toHaveBeenCalledWith(1, 101, expect.stringContaining("Не удалось подтвердить добавление"));
    expect(ctx.reply).toHaveBeenLastCalledWith("ℹ️ 1 ссылок уже в очереди, добавлено 2.", expect.anything());
  });

  it("sends a failure reply if Telegram cannot edit the acknowledgement", async () => {
    mocks.queue.add.mockRejectedValueOnce(new Error("synthetic queue failure"));
    const ctx = context(url(1));
    ctx.api.editMessageText.mockRejectedValueOnce(new Error("synthetic edit failure"));

    await handleMessage(ctx);

    expect(ctx.reply).toHaveBeenLastCalledWith(expect.stringContaining("Не удалось подтвердить добавление"), expect.anything());
  });

  it("continues the batch even if both failure notifications are rejected", async () => {
    mocks.queue.add.mockRejectedValueOnce(new Error("synthetic queue failure"));
    const ctx = context([url(1), url(2)].join(" "));
    ctx.api.editMessageText.mockRejectedValueOnce(new Error("synthetic edit failure"));
    ctx.reply.mockResolvedValueOnce({ message_id: 100 }).mockRejectedValueOnce(new Error("ETIMEDOUT http://synthetic-user:synthetic-secret@proxy.invalid"));

    await expect(handleMessage(ctx)).resolves.toBeUndefined();

    expect(mocks.queue.add).toHaveBeenCalledTimes(2);
    expect(mocks.queue.add).toHaveBeenLastCalledWith("download", expect.objectContaining({
      url: url(2), messageId: 7, chatId: 1,
    }), expect.objectContaining({ attempts: 3, jobId: "1:7:1" }));
    expect(console.error).toHaveBeenCalledWith("Failed to report queue submission failure:", "ETIMEDOUT");
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).not.toContain("synthetic-secret");
  });

  it.each([
    { code: undefined, message: "MISCONF synthetic-secret", expected: "MISCONF" },
    { code: undefined, message: "READONLY synthetic-secret", expected: "READONLY" },
    { code: "ENOSPC", message: "synthetic-secret", expected: "ENOSPC" },
    { code: "http://synthetic-user:synthetic-secret@proxy.invalid", message: "unknown synthetic-secret", expected: "UNKNOWN" },
  ])("logs only a safe enqueue failure category: $expected", async ({ code, message, expected }) => {
    mocks.queue.add.mockRejectedValueOnce(Object.assign(new Error(message), { code }));

    await handleMessage(context(url(1)));

    expect(console.error).toHaveBeenCalledWith("Failed to enqueue download:", expected);
    const output = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(output).not.toContain("synthetic-secret");
    expect(output).not.toContain("synthetic-user");
    expect(output).not.toContain("proxy.invalid");
  });

  it("does not log the proxy URL or its credentials", () => {
    const output = logs.mock.calls.flat().join(" ");
    expect(output).not.toContain("synthetic-user");
    expect(output).not.toContain("synthetic-password");
    expect(output).not.toContain("proxy.invalid");
  });
});
