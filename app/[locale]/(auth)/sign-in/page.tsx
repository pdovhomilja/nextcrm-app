import { getTranslations } from "next-intl/server";

import { LoginComponent } from "./components/LoginComponent";

const SignInPage = async () => {
  const t = await getTranslations("AuthPages");

  return (
    <div className="h-full px-4">
      <div className="py-10">
        <h1 className="scroll-m-20 text-4xl font-extrabold tracking-tight lg:text-5xl">
          {t("welcome", { appName: process.env.NEXT_PUBLIC_APP_NAME ?? "" })}
        </h1>
      </div>
      <div>
        <LoginComponent />
      </div>
    </div>
  );
};

export default SignInPage;
