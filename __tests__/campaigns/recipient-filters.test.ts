import { sendStepSkipReason } from "@/lib/campaigns/recipient-filters";

describe("recipient-filters", () => {
  describe("sendStepSkipReason", () => {
    it("skips when the record is already sent", () => {
      expect(
        sendStepSkipReason({
          status: "sent",
          unsubscribed_at: null,
          target: { do_not_email: false },
        })
      ).toBe("already sent");
    });

    it.each(["sending", "delivered", "bounced", "unknown", "some-future-status"])("skips a %s send", (status) => {
      expect(
        sendStepSkipReason({ status, unsubscribed_at: null, target: { do_not_email: false } })
      ).toBe(`already ${status}`);
    });

    it("lets a failed send go out again", () => {
      expect(
        sendStepSkipReason({ status: "failed", unsubscribed_at: null, target: { do_not_email: false } })
      ).toBeNull();
    });

    it("does not retry a failed send to a recipient who unsubscribed or is suppressed", () => {
      expect(
        sendStepSkipReason({ status: "failed", unsubscribed_at: new Date("2026-01-01"), target: { do_not_email: false } })
      ).toBe("recipient unsubscribed");
      expect(
        sendStepSkipReason({ status: "failed", unsubscribed_at: null, target: { do_not_email: true } })
      ).toBe("recipient globally suppressed");
    });

    it("skips when the recipient unsubscribed", () => {
      expect(
        sendStepSkipReason({
          status: "queued",
          unsubscribed_at: new Date("2026-01-01"),
          target: { do_not_email: false },
        })
      ).toBe("recipient unsubscribed");
    });

    it("skips when the target is globally suppressed", () => {
      expect(
        sendStepSkipReason({
          status: "queued",
          unsubscribed_at: null,
          target: { do_not_email: true },
        })
      ).toBe("recipient globally suppressed");
    });

    it("returns null when the send may proceed", () => {
      expect(
        sendStepSkipReason({
          status: "queued",
          unsubscribed_at: null,
          target: { do_not_email: false },
        })
      ).toBeNull();
    });
  });
});
