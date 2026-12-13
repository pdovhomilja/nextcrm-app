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

it("returns null when Resend takes the mail", async () => {
  send.mockResolvedValue(sent);
  expect(await run()).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
  expect(log).not.toHaveBeenCalled();
});

it("returns and logs only the error's name when Resend refuses the mail", async () => {
  send.mockResolvedValue(answer("validation_error", 403));
  expect(await run()).toBe("validation_error");
  expect(send).toHaveBeenCalledTimes(1);
  expect(log.mock.calls).toEqual([["[TEST] email not sent: validation_error"]]);
});

it("tries once more after a rate limit, as a new request", async () => {
  send.mockResolvedValueOnce(answer("rate_limit_exceeded", 429)).mockResolvedValueOnce(sent);
  expect(await run()).toBeNull();
  const [first, second] = send.mock.calls.map((c) => c[1].idempotencyKey);
  expect(first).toBeTruthy();
  expect(second).not.toBe(first);
});

it("tries once more after no answer, with the same key, so a mail that did arrive is not sent twice", async () => {
  send.mockResolvedValueOnce(answer("application_error", null)).mockResolvedValueOnce(sent);
  expect(await run()).toBeNull();
  const [first, second] = send.mock.calls;
  expect(second).toEqual(first);
});

it("gives up after the second try", async () => {
  send.mockResolvedValue(answer("rate_limit_exceeded", 429));
  expect(await run()).toBe("rate_limit_exceeded");
  expect(send).toHaveBeenCalledTimes(2);
});

it("never throws", async () => {
  send.mockRejectedValue(new Error("template broke for a@x.example"));
  expect(await run()).toBe("send_failed");
  expect(log.mock.calls).toEqual([["[TEST] email not sent: send_failed"]]);
});

it("says so when no usable API key is configured, without quoting the key", async () => {
  (resendHelper as jest.Mock).mockRejectedValue(new Error("bad header value re_secret"));
  expect(await run()).toBe("not_configured");
  expect(send).not.toHaveBeenCalled();
  expect(log.mock.calls).toEqual([["[TEST] email not sent: not_configured"]]);
});
