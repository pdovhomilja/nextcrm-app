import { StopIcon, PauseIcon, PlayIcon } from "@radix-ui/react-icons";

export const statuses = [
  {
    value: "ACTIVE",
    icon: PlayIcon,
  },
  {
    value: "INACTIVE",
    icon: StopIcon,
  },
  {
    value: "PENDING",
    icon: PauseIcon,
  },
];
export const roles = [
  {
    value: "admin",
    icon: PlayIcon,
  },
  {
    value: "manager",
    icon: PauseIcon,
  },
  {
    value: "user",
    icon: StopIcon,
  },
  {
    value: "partner",
    icon: StopIcon,
  },
];
