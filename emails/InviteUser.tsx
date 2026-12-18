import {
  Body,
  Button,
  Container,
  Column,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Tailwind,
  Text,
} from "@react-email/components";
import * as React from "react";
import { emailTranslator } from "@/lib/email-i18n";

interface VercelInviteUserEmailProps {
  username: string;
  invitedByUsername: string;
  userLanguage: string;
}

const baseUrl = process.env.NEXT_PUBLIC_APP_URL;

export const InviteUserEmail = ({
  username,
  invitedByUsername,
  userLanguage,
}: VercelInviteUserEmailProps) => {
  const { t, lang, dir } = emailTranslator(userLanguage);
  const previewText = t("inviteUser.preview", { invitedBy: invitedByUsername });

  return (
    <Html lang={lang} dir={dir}>
      <Head />
      <Preview>{previewText}</Preview>
      <Tailwind>
        <Body className="bg-white my-auto mx-auto font-sans">
          <Container className="border border-solid border-slate-300 rounded-md my-[40px] mx-auto p-[20px] w-[465px]">
            <Heading className="text-black text-2xl font-normal text-center p-0 my-[30px] mx-0">
              {t("inviteUser.heading")}
            </Heading>
            <Text className="text-black text-sm leading-[24px]">
              {t("common.hello", { username })}
            </Text>
            <Text className="text-black text-sm leading-[24px]">
              <strong>{invitedByUsername}</strong>
              {/*   (
            <Link
                href={`mailto:${invitedByEmail}`}
                className="text-blue-600 no-underline"
              >
                {invitedByEmail}
              </Link>   )*/}
              {t("inviteUser.invitedYou")}
            </Text>
            <Text>
              <strong>{process.env.NEXT_PUBLIC_APP_NAME}</strong>
              {t("inviteUser.appLabel")}
              <strong>{process.env.NEXT_PUBLIC_APP_URL}</strong>.
            </Text>
            <Text className="text-black text-sm leading-[24px]">
              {t("inviteUser.accept")}
            </Text>

            <Section className="text-center mt-[32px] mb-[32px]">
              <Button
                className="bg-slate-800 rounded-md text-white  py-3 px-4 text-xs font-semibold no-underline text-center"
                href={process.env.NEXT_PUBLIC_APP_URL}
              >
                {t("inviteUser.button")}
              </Button>
            </Section>
            <Text className="text-black text-sm leading-[24px]">
              {t("inviteUser.copyLink")}{" "}
              <Link
                href={process.env.NEXT_PUBLIC_APP_URL}
                className="text-blue-600 no-underline"
              >
                {process.env.NEXT_PUBLIC_APP_URL}
              </Link>
            </Text>
            <Hr className="border border-solid border-[#eaeaea] my-[26px] mx-0 w-full" />
            <Text className="text-slate-500 text-muted-foreground text-xs leading-[24px]">
              {t("inviteUser.intendedFor")}
              <span className="text-black">{username}. </span>
              {t("inviteUser.ignoreNotice")}
            </Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
};

export default InviteUserEmail;
