const send = jest.fn();
jest.mock("@/lib/resend", () => ({ __esModule: true, default: jest.fn() }));

import { deliver } from "@/lib/deliver";
import resendHelper from "@/lib/resend";

const mail = { from: "app@x.example", to: "a@x.example", subject: "Your code: 123456", text: "123456" };
const sent = { data: { id: "m1" }, error: null };
const answer = (name: string, statusCode: number | null) => ({ data: null, error: { name, statusCode, message: "raw text about a@x.example" } });

let log: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  send.mockReset();
  (resendHelper as jest.Mock).mockResolvedValue({ emails: { send } });
  log = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  jest.useRealTimers();
  log.mockRestore();
});
const run = async () => {
  const result = deliver("TEST", mail);
  await jest.runAllTimersAsync();
  return result;
};

it("says sent when Resend takes the mail", async () => {
  send.mockResolvedValue(sent);
  expect(await run()).toEqual({ sent: true });
  expect(send).toHaveBeenCalledTimes(1);
  expect(log).not.toHaveBeenCalled();
});

it("returns and logs only the error's name when Resend refuses the mail", async () => {
  send.mockResolvedValue(answer("validation_error", 403));
  expect(await run()).toEqual({ sent: false, reason: "validation_error", refused: true });
  expect(send).toHaveBeenCalledTimes(1);
  expect(log.mock.calls).toEqual([["[TEST] email not sent: validation_error"]]);
});

it.each([
  ["a rate limit", answer("rate_limit_exceeded", 429)],
  ["no answer", answer("application_error", null)],
])("tries once more after %s, with the same key, so a mail that did arrive is not sent twice", async (_label, first) => {
  send.mockResolvedValueOnce(first).mockResolvedValueOnce(sent);
  expect(await run()).toEqual({ sent: true });
  const [a, b] = send.mock.calls.map((c) => c[1].idempotencyKey);
  expect(a).toBeTruthy();
  expect(b).toBe(a);
});

it.each([
  ["an error without a name", { data: null, error: { message: "bad gateway", statusCode: 502 } }],
  ["no data and no error", { data: null, error: null }],
])("counts %s as not sent", async (_label, response) => {
  send.mockResolvedValue(response);
  expect(await run()).toEqual({ sent: false, reason: "send_failed", refused: false });
  expect(log.mock.calls).toEqual([["[TEST] email not sent: send_failed"]]);
});

it("counts a key Resend already has with another body as sent, and logs it without the key or an address", async () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  send.mockResolvedValue(answer("invalid_idempotent_request", 409));
  expect(await deliver("TEST", mail, { idempotencyKey: "report/1" })).toEqual({ sent: true });
  expect(send.mock.calls[0][1].idempotencyKey).toBe("report/1");
  expect(warn.mock.calls).toEqual([["[TEST] email counted as sent: Resend already has an email with this key"]]);
  warn.mockRestore();
});

it("limits the time of each try", async () => {
  send.mockResolvedValue(sent);
  await run();
  expect(send.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
});

it("uses the client it is given instead of reading the key again", async () => {
  send.mockResolvedValue(sent);
  (resendHelper as jest.Mock).mockClear();
  expect(await deliver("TEST", mail, { resend: { emails: { send } } as never })).toEqual({ sent: true });
  expect(resendHelper).not.toHaveBeenCalled();
});

it("gives up after the second try", async () => {
  send.mockResolvedValue(answer("rate_limit_exceeded", 429));
  expect(await run()).toEqual({ sent: false, reason: "rate_limit_exceeded", refused: false });
  expect(send).toHaveBeenCalledTimes(2);
});

it("never throws", async () => {
  send.mockRejectedValue(new Error("template broke for a@x.example"));
  expect(await run()).toEqual({ sent: false, reason: "send_failed", refused: false });
  expect(log.mock.calls).toEqual([["[TEST] email not sent: send_failed"]]);
});

it("says so when no usable API key is configured, without quoting the key", async () => {
  (resendHelper as jest.Mock).mockRejectedValue(new Error("bad header value re_secret"));
  expect(await run()).toEqual({ sent: false, reason: "not_configured", refused: true });
  expect(send).not.toHaveBeenCalled();
  expect(log.mock.calls).toEqual([["[TEST] email not sent: not_configured"]]);
});

// A caller that may send again later needs to know whether the mail can be out. Only a clear no from Resend is one.
it.each([
  ["no answer on both tries", false, answer("application_error", null)],
  ["a 500", false, answer("internal_server_error", 500)],
  ["a 503 without a JSON body", false, answer("application_error", 503)],
  ["a 408 from a proxy", false, answer("application_error", 408)],
  ["a rate limit", false, answer("rate_limit_exceeded", 429)],
  ["a request with the same key still running", false, answer("concurrent_idempotent_requests", 409)],
  ["a 422", true, answer("validation_error", 422)],
  ["a sender address Resend does not take", true, answer("invalid_from_address", 403)],
  ["a used-up daily quota", true, answer("daily_quota_exceeded", 429)],
])("after %s, refused is %s", async (_label, refused, response) => {
  send.mockResolvedValue(response);
  expect(await run()).toEqual({ sent: false, reason: response.error.name, refused });
});
