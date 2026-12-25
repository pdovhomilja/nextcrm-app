const sendMail = jest.fn();
jest.mock("nodemailer", () => ({ __esModule: true, default: { createTransport: () => ({ sendMail }) } }));

import sendEmail from "@/lib/sendmail";

const mail = { from: "app@x.example", to: "a@x.example", subject: "S", text: "T" };
const log = jest.spyOn(console, "error").mockImplementation(() => {});
const info = jest.spyOn(console, "log").mockImplementation(() => {});

it("tells the caller whether the mail server took the email", async () => {
  sendMail.mockResolvedValueOnce({});
  expect(await sendEmail(mail)).toBe(true);
  expect(info.mock.calls).toEqual([["Email sent"]]); // without the address

  sendMail.mockRejectedValueOnce(Object.assign(new Error("550 <a@x.example> raw text"), { code: "EENVELOPE" }));
  expect(await sendEmail(mail)).toBe(false);
  expect(log.mock.calls).toEqual([["Error occurred while sending email: EENVELOPE"]]);
});
