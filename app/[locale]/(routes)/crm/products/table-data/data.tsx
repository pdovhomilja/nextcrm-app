import {
  BoxIcon,
  WrenchIcon,
  FileEditIcon,
  CheckCircle2Icon,
  ArchiveIcon,
  CalendarIcon,
  CalendarDaysIcon,
  CalendarRangeIcon,
  TimerIcon,
} from "lucide-react";

export const productTypes = [
  {
    value: "PRODUCT",
    icon: BoxIcon,
  },
  {
    value: "SERVICE",
    icon: WrenchIcon,
  },
];

export const productStatuses = [
  {
    value: "DRAFT",
    icon: FileEditIcon,
  },
  {
    value: "ACTIVE",
    icon: CheckCircle2Icon,
  },
  {
    value: "ARCHIVED",
    icon: ArchiveIcon,
  },
];

export const billingPeriods = [
  {
    value: "MONTHLY",
    label: "Monthly",
    icon: CalendarIcon,
  },
  {
    value: "QUARTERLY",
    label: "Quarterly",
    icon: CalendarDaysIcon,
  },
  {
    value: "ANNUALLY",
    label: "Annually",
    icon: CalendarRangeIcon,
  },
  {
    value: "ONE_TIME",
    label: "One Time",
    icon: TimerIcon,
  },
];
