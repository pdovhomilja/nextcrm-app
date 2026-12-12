import type { ReactNode } from "react";
import { Lock } from "lucide-react";

interface HeadingProps {
  title: ReactNode;
  description: string;
  visibility?: string;
}

const Heading = ({ title, description, visibility }: HeadingProps) => {
  return (
    <div>
      <h2 className="flex gap-2 text-3xl font-bold tracking-tight">
        {title}
        {visibility === "private" ? <Lock /> : ""}
      </h2>
      <p className="text-sm text-muted-foreground py=1">{description}</p>
    </div>
  );
};

export default Heading;
