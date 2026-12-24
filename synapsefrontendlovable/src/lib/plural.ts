/** plural(1, "question") is "1 question", plural(2, "question") is "2 questions". */
export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
