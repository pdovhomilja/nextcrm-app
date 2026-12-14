import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CheckCircledIcon,
  CircleIcon,
  CrossCircledIcon,
  QuestionMarkCircledIcon,
  StopwatchIcon,
} from "@radix-ui/react-icons";

export const labels = [
  {
    value: "bug",
  },
  {
    value: "feature",
  },
  {
    value: "documentation",
  },
];

export const statuses = [
  {
    value: "ACTIVE",
    icon: QuestionMarkCircledIcon,
  },
  {
    value: "PENDING",
    icon: CircleIcon,
  },
  {
    value: "COMPLETE",
    icon: StopwatchIcon,
  },
];

export const priorities = [
  {
    value: "low",
    icon: ArrowDownIcon,
  },
  {
    value: "normal",
    icon: ArrowRightIcon,
  },
  {
    value: "medium",
    icon: ArrowRightIcon,
  },
  {
    value: "high",
    icon: ArrowUpIcon,
  },
  {
    value: "critical",
    icon: ArrowUpIcon,
  },
];
