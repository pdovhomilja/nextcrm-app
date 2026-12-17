const TASK_PRIORITIES = ["low", "normal", "medium", "high", "critical"] as const;
type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** The text to show for a task priority: the translation of a known value (`t` is the `Common` translator), any other text as it is. */
export function taskPriorityText<P extends string | null | undefined>(t: (key: TaskPriority) => string, priority: P): P | string {
  return priority && (TASK_PRIORITIES as readonly string[]).includes(priority) ? t(priority as TaskPriority) : priority;
}
