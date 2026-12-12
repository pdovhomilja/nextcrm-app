import { fetchFxRate } from "@/lib/invoices/fx";

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

describe("fetchFxRate", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("returns 1 when from === to", async () => {
    const rate = await fetchFxRate("USD", "USD");
    expect(rate.toString()).toBe("1");
  });

  it("uses Frankfurter when it answers", async () => {
    const fetchMock = jest.fn().mockResolvedValue(jsonResponse({ rates: { EUR: 0.92 } }));
    global.fetch = fetchMock;
    const rate = await fetchFxRate("USD", "EUR");
    expect(rate.toString()).toBe("0.92");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.frankfurter.app/latest?from=USD&to=EUR");
  });

  it("asks the second host when Frankfurter fails", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 503))
      .mockResolvedValueOnce(jsonResponse({ rates: { EUR: 0.91 } }));
    global.fetch = fetchMock;
    const rate = await fetchFxRate("USD", "EUR", new Date("2026-12-01T00:00:00Z"));
    expect(rate.toString()).toBe("0.91");
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://allratestoday.com/api/compat/frankfurter/2026-12-01?from=USD&to=EUR"
    );
  });

  it("throws when both hosts fail", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("network down"));
    await expect(fetchFxRate("USD", "EUR")).rejects.toThrow("network down");
  });
});
