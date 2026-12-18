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
  commentFromUser: string;
  username: string;
  userLanguage: string;
  comment: string;
  taskId: string;
}

const baseUrl = process.env.NEXT_PUBLIC_APP_URL;

export const NewTaskCommentEmail = ({
  commentFromUser,
  username,
  userLanguage,
  comment,
  taskId,
}: VercelInviteUserEmailProps) => {
  const { t, lang, dir } = emailTranslator(userLanguage);
  const previewText = t("taskComment.preview", { app: process.env.NEXT_PUBLIC_APP_NAME ?? "" });

  return (
    <Html lang={lang} dir={dir}>
      <Head />
      <Preview>{previewText}</Preview>
      <Tailwind>
        <Body className="bg-white my-auto mx-auto font-sans">
          <Container className="border border-solid border-[#eaeaea] rounded my-[40px] mx-auto p-[20px] w-[465px]">
            <Heading className="text-black text-2xl font-normal text-center p-0 my-[30px] mx-0">
              {t("taskComment.heading")}
            </Heading>
            <Text className="text-black text-sm leading-[24px]">
              {t("common.hello", { username })}
            </Text>
            <Text className="text-black text-sm leading-[24px]">
              <strong>{commentFromUser}</strong>
              {t("taskComment.body")}
            </Text>
            <Text className="text-black text-sm leading-[24px]">
              {t("taskComment.commentLabel")}
              <strong>{comment}</strong>
            </Text>
            <Text className="text-black text-sm leading-[24px]">
              {t("common.detailsHere")}

              <strong>{`${process.env.NEXT_PUBLIC_APP_URL}/projects/tasks/viewtask/${taskId}`}</strong>
            </Text>
            <Section className="text-center mt-[32px] mb-[32px]">
              <Button
                className="bg-slate-800 rounded-md text-white  py-3 px-4 text-xs font-semibold no-underline text-center"
                href={`${process.env.NEXT_PUBLIC_APP_URL}/projects/tasks/viewtask/${taskId}`}
              >
                {t("common.viewTask")}
              </Button>
            </Section>
            <Hr className="border border-solid border-[#eaeaea] my-[26px] mx-0 w-full" />
            <Text className="text-[#666666] text-xs leading-[24px]">
              {t("common.intendedFor")}
              <span className="text-black">{username}</span>.
              <span className="text-black"></span>.
              {t("common.ignoreNotice")}
            </Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
};

export default NewTaskCommentEmail;
