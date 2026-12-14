import { z } from "zod";
import { ActionState } from "@/lib/create-safe-action";
import { SendMailToAll } from "./schema";

type Message = {
  title: string;
  message: string;
  total: number;
  failed: number;
};

export type InputType = z.infer<typeof SendMailToAll>;
export type ReturnType = ActionState<InputType, Message>;
