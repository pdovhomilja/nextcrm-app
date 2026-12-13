import {
  BoxIcon,
  WrenchIcon,
  FileEditIcon,
  CheckCircle2Icon,
  ArchiveIcon,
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
