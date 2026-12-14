import nodemailer from "nodemailer";

interface EmailOptions {
  from: string | undefined;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Never throws: returns false when the mail server did not take the email. */
export default async function sendEmail(
  emailOptions: EmailOptions
): Promise<boolean> {
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: 465,
    secure: true,
    auth: {
      user: process.env.EMAIL_USERNAME,
      pass: process.env.EMAIL_PASSWORD,
    },
  });

  try {
    await transporter.sendMail(emailOptions);
    console.log(`Email sent to ${emailOptions.to}`);
    return true;
  } catch (error: any | Error) {
    // Not the error's text: it can hold the recipient's address and the server's answer.
    console.error(`Error occurred while sending email: ${error.code}`);
    return false;
  }
}
