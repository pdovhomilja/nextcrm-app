import {
  CheckCircledIcon,
  CircleIcon,
  CrossCircledIcon,
  StopwatchIcon,
} from "@radix-ui/react-icons";

export const documentSystemTypes = [
  { value: "RECEIPT" },
  { value: "CONTRACT" },
  { value: "OFFER" },
  { value: "OTHER" },
];

export const processingStatuses = [
  { value: "PENDING", icon: CircleIcon },
  { value: "PROCESSING", icon: StopwatchIcon },
  { value: "READY", icon: CheckCircledIcon },
  { value: "FAILED", icon: CrossCircledIcon },
];
