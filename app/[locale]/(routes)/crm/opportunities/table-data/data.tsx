import {
  CircleIcon,
  QuestionMarkCircledIcon,
  StopwatchIcon,
} from "@radix-ui/react-icons";

export const statuses = [
  {
    value: "ACTIVE",
    icon: QuestionMarkCircledIcon,
  },
  {
    value: "INACTIVE",
    icon: CircleIcon,
  },
  {
    value: "PENDING",
    icon: CircleIcon,
  },
  {
    value: "CLOSED",
    icon: StopwatchIcon,
  },
];
