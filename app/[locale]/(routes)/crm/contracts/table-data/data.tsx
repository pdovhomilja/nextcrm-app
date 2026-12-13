import {
  CircleIcon,
  QuestionMarkCircledIcon,
  StopwatchIcon,
} from "@radix-ui/react-icons";
import { PenLineIcon, Rotate3D } from "lucide-react";

export const statuses = [
  {
    value: "NOTSTARTED",
    icon: QuestionMarkCircledIcon,
  },
  {
    value: "INPROGRESS",
    icon: Rotate3D,
  },
  {
    value: "SIGNED",
    icon: PenLineIcon,
  },
];
