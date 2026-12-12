import { fetchFxRate } from "@/lib/invoices/fx";

/** Frankfurter's answer for 1 USD in CZK, recorded 2026-12-12. */
const USD_CZK = { amount: 1.0, base: "USD", date: "2026-12-11", rates: { CZK: 22.639 } };

describe("fetchFxRate", () => {
  const realFetch = global.fetch;
  const fetchMock = jest.fn();
  const answer = (body: unknown) =>
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => body });

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it("returns 1 when from === to", async () => {
    const rate = await fetchFxRate("USD", "USD");
    expect(rate.toString()).toBe("1");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks Frankfurter's current host and returns its rate", async () => {
    answer(USD_CZK);
    const rate = await fetchFxRate("USD", "CZK");
    expect(rate.toString()).toBe("22.639");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.frankfurter.dev/v1/latest?base=USD&symbols=CZK"
    );
  });

  it.each([
    ["zero", 0],
    ["negative", -5],
    ["infinite", Infinity],
    ["not a number", NaN],
    ["text", "22.639"],
    ["null", null],
    ["missing", undefined],
  ])("rejects a rate that is %s", async (_label, rate) => {
    answer({ ...USD_CZK, rates: { CZK: rate } });
    await expect(fetchFxRate("USD", "CZK")).rejects.toThrow("FX rate USD->CZK");
  });

  it("rejects an answer without rates", async () => {
    answer({ message: "not found" });
    await expect(fetchFxRate("USD", "CZK")).rejects.toThrow("FX rate USD->CZK");
  });

  it("rejects a rate for another base currency", async () => {
    answer({ ...USD_CZK, base: "EUR" });
    await expect(fetchFxRate("USD", "CZK")).rejects.toThrow("FX rate USD->CZK");
  });

  it("gives up after 5 seconds", async () => {
    // The real timer would hold the suite for 5 s: hand back a signal that has already fired.
    const timeout = jest
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort(new Error("timed out")));
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return { ok: true, status: 200, json: async () => USD_CZK };
    });
    await expect(fetchFxRate("USD", "CZK")).rejects.toThrow("timed out");
    expect(timeout).toHaveBeenCalledWith(5000);
  });
});
